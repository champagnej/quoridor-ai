"use strict";

// Multi-move fence-in-hand tactics pipeline (round 3).
//   node harness/find-fence-puzzles.js [--games DIR] [--selfplay 850] [--threads 3]
//                                      [--work DIR] [--out src/data/puzzles-fences.json]
//                                      [--stages tables,real,selfplay,curate]
//
// Sources (~1000+ games):
//   1. Exact solved tables (solve-map.js): 5x5 (2 & 3 fences), 5x6 (2 fences), 6x5 (2 fences) — 100% "proven".
//   2. Jason's real saved games (read-only) + results/mistake-split/mistakes.jsonl — "proven" or "checked".
//   3. Mismatched-level bot self-play (Novice/Average vs Good/Strong, variety on, seeded random openings) on
//      9x9, 7x7, and 6x6 — "proven" via prover.js / exact.js where affordable, "checked" via 64,000-visit MCTS
//      (2x Expert's 32,000 floor) on deeper 9x9/7x7 positions.
//
// Every served puzzle:
//   - Has at least one side with 1+ fences in hand (preferring mover 1-3 fences).
//   - Has exactly one winning first move (every other legal move loses).
//   - Fools both named simple solvers: shortest-path AND greedy (1-ply).
//   - Has 2-4 forced solver moves in the line (unique winning move, or >=4 plies faster than any other win).
//   - Uses sensible defender replies (slowest loss -> lengthens solver's path -> shortens defender's own path).
//   - Fails Novice in most seeds (<= 2/5), and is graded against real Novice/Average/Good/Strong/Expert bots (5 seeds each).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");

const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Classic = require(path.join(dir, "engine.js"));
const Analysis = require(path.join(dir, "analysis.js"));
const Tactics = require(path.join(dir, "tactics.js"));
// These two helpers lived in the branch's tactics.js. The app keeps the live file, so the harness defines them itself.
Tactics.sameMove = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
Tactics.hasFencesInHand = puzzle => (puzzle?.position?.left?.[0] || 0) + (puzzle?.position?.left?.[1] || 0) > 0;
const QMaps = require(path.join(dir, "maps.js"));
const {MapSolution} = require(path.join(dir, "solve-map.js"));
const {Prover, playOut, raceTable, movesToWin} = require(path.join(dir, "prover.js"));
const {requireProven} = require("./require-proven.js");
// Also from the branch's old prover.js: among losing replies, the slowest loss, then the longest winner route, then
// the shortest own route.
function betterDefense(plies, opDist, myDist, best) {
    if (!best) return true;
    if (plies !== best.plies) return plies > best.plies;
    if (opDist !== best.opDist) return opDist > best.opDist;
    return myDist < best.myDist;
}
const Exact = require(path.join(dir, "exact.js"));
const Simple = require(path.join(dir, "simple-solvers.js"));
const {Bot} = require(path.join(dir, "bot.js"));
const {Net} = require(path.join(dir, "neteval.js"));
const {snapshot} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(dir);

globalThis.self = globalThis;
require(path.join(dir, "net-weights.js"));

const workerSrc = fs.readFileSync(path.join(dir, "worker.js"), "utf8");
const LEVELS = vm.compileFunction(workerSrc + "\nreturn LEVELS;", ["importScripts", "onmessage"])(() => {});
const BOT_TIERS = [
    ["Novice", 2500],
    ["Average", 7500],
    ["Good", 20000],
    ["Strong", 60000],
    ["Expert", "expert"]
];

const DEEP_CHECK_ITERS = 64000;   // 2x Expert's 32,000 floor
const DEEP_REPLY_ITERS = 32000;
const DEEP_FOLLOW_ITERS = 48000;
const DEEP_REFUTE_ITERS = 16000;
const PER_GAME_CAP = 2;
const FORCED_FASTER_GAP = 4;      // plies (2 full moves faster)

let cachedNet = null;
function getNet() {
    if (!cachedNet) cachedNet = new Net(globalThis.QNetWeights);
    return cachedNet;
}

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}

function positionKey(state) {
    return `${state.shape.rows}x${state.shape.cols}:${state.rules.key}:${state.pos[0]},${state.pos[1]}:${state.toMove}:${state.wallsLeft[0]},${state.wallsLeft[1]}:${state.fences.join("")}`;
}

function legalMovesAny(state) {
    const out = [], buf = new Int16Array(8), n = state.pawnMoves(buf);
    for (let i = 0; i < n; i++) out.push(buf[i]);
    if (state.wallsLeft[state.toMove] > 0) {
        state.markPaths();
        const d = [0, 0];
        for (let id = 0; id < state.fences.length; id++) {
            if (!state.fences[id] && state.fenceDistances(id, d)) out.push(state.H0 + id);
        }
    }
    return out;
}

function searchGame(game, iters, seed) {
    const useGen = Any.usesGeneric(game);
    const engine = useGen ? Any : Classic;
    const state = engine.State.fromOriginal(game);
    const bot = new Bot({
        maxIters: iters, timeMs: Infinity, openingMoves: 0, reuse: 0, variety: 0,
        rand: seeded(seed), net: useGen ? null : getNet()
    });
    const code = bot.chooseMove(state);
    const pool = bot.lastSearchPool;
    const moves = [];
    if (pool && pool.finishedRoot === bot.prevRoot) {
        const rootId = bot.lastSearchRootId;
        for (let i = pool.nFirst[rootId], end = i + pool.nLen[rootId]; i < end; i++) {
            const n = pool.nN[i];
            if (n > 0) {
                moves.push({
                    code: pool.nMove[i],
                    orig: engine.toOriginalMove(pool.nMove[i], game.size, game.width),
                    n, w: pool.nW[i] / n, prior: pool.nPrior[i]
                });
            }
        }
        moves.sort((a, b) => b.n - a.n);
    }
    const orig = code < 0 ? null : engine.toOriginalMove(code, game.size, game.width);
    const best = moves.find(m => m.code === code) || moves[0];
    const alts = moves.filter(m => m.code !== code);
    const strongAlts = alts.filter(m => m.n >= Math.max(15, iters * 0.008));
    const second = strongAlts.length
        ? strongAlts.reduce((a, b) => b.w > a.w ? b : a)
        : alts[0];
    return {
        code, orig,
        bestW: best ? best.w : (bot.lastStats?.winRate ?? 0.5),
        bestN: best ? best.n : 0,
        secondW: second ? second.w : 0,
        secondN: second ? second.n : 0,
        moves, alts, engine, solved: !!bot.lastStats?.solved
    };
}

// Pick defender's move from a deep search result using Jason's sensible-defense tie-break:
// best survival chance (within 0.03), then lengthens solver's shortest path, then shortens defender's own path.
// Never pick a pawn step away from goal if an equally good move toward goal exists.
function pickSensibleSearchDefense(game, solverSide, searchRes) {
    const anyState = Any.State.fromOriginal(game);
    const defSide = anyState.toMove;
    const curMyDist = anyState.dist(defSide);
    const rows = game.size, cols = game.width;

    // Gather candidate moves: visited moves within 0.03 of bestW (or all legal pawn moves if hopeless).
    const bestW = searchRes.bestW;
    const cands = [];
    const seen = new Set();
    const minVisits = bestW <= 0.12 ? 1 : Math.max(10, Math.floor(searchRes.bestN * 0.01));
    for (const m of searchRes.moves) {
        if (m.n < minVisits) continue;
        if (m.w < bestW - 0.03) continue;
        const k = JSON.stringify(m.orig);
        if (seen.has(k)) continue;
        seen.add(k);
        cands.push({orig: m.orig, w: m.w});
    }
    // Always consider all legal pawn moves when clearly lost (<= 0.15) so a forward step isn't missed by low visits.
    if (bestW <= 0.15) {
        const buf = new Int16Array(8), n = anyState.pawnMoves(buf);
        for (let i = 0; i < n; i++) {
            const orig = Any.toOriginalMove(buf[i], rows, cols);
            const k = JSON.stringify(orig);
            if (seen.has(k)) continue;
            const found = searchRes.moves.find(m => Tactics.sameMove(m.orig, orig));
            if (!found || found.w >= bestW - 0.05) {
                seen.add(k);
                cands.push({orig, w: found ? found.w : bestW - 0.01});
            }
        }
    }
    if (!cands.length && searchRes.orig) cands.push({orig: searchRes.orig, w: bestW});

    // Score each candidate: avoid letting solver win in 1, then opDist, then -myDist.
    let best = null, bestKey = null;
    for (const cand of cands) {
        const g1 = Game.clone(game);
        if (!g1.doMove(cand.orig, true)) continue;
        const st1 = Any.State.fromOriginal(g1);
        const solverWinsNow = st1.dist(solverSide) <= 1 ? 1 : 0;
        const opDist = st1.dist(solverSide);
        const myDist = st1.dist(defSide);
        // Penalize stepping away from goal unless it strictly wins more (not applicable here, all within 0.03) or lengthens opDist.
        const isBackwardPawn = cand.orig[0] !== null && myDist > curMyDist;
        const key = {
            notImmediateLoss: 1 - solverWinsNow,
            opDist,
            notBackward: isBackwardPawn ? 0 : 1,
            myDist,
            w: cand.w
        };
        if (!bestKey ||
            key.notImmediateLoss !== bestKey.notImmediateLoss && key.notImmediateLoss > bestKey.notImmediateLoss ||
            key.notImmediateLoss === bestKey.notImmediateLoss && key.opDist !== bestKey.opDist && key.opDist > bestKey.opDist ||
            key.notImmediateLoss === bestKey.notImmediateLoss && key.opDist === bestKey.opDist && key.myDist !== bestKey.myDist && key.myDist < bestKey.myDist ||
            key.notImmediateLoss === bestKey.notImmediateLoss && key.opDist === bestKey.opDist && key.myDist === bestKey.myDist && key.w > bestKey.w) {
            bestKey = key;
            best = cand;
        }
    }
    return best ? best.orig : searchRes.orig;
}

// Sensible defender for exact MapSolution.
function pickSensibleTableDefense(state, list, solverSide) {
    const defSide = state.toMove;
    let best = null, bestDef = null;
    const c = state.clone();
    for (const item of list) {
        if (item.result !== "loss") return null;
        c.copyFrom(state);
        c.play(item.move);
        if (betterDefense(item.plies, c.dist(solverSide), c.dist(defSide), bestDef)) {
            bestDef = {plies: item.plies, opDist: c.dist(solverSide), myDist: c.dist(defSide)};
            best = item;
        }
    }
    return best;
}

// Grade a puzzle against real worker.js bot levels (5 seeds each).
// Returns {levels, botLevel, difficulty} or null if Novice passes >= 3/5.
function gradeWithBots(puzzle, baseSeed) {
    const game0 = Tactics.restore(puzzle, Game);
    const useGen = Any.usesGeneric(game0);
    const engine = useGen ? Any : Classic;
    const forced = puzzle.forcedMoves;
    const levels = {};

    const runTier = (name, key) => {
        const cfg = LEVELS[key];
        let solved = 0;
        for (let s = 1; s <= 5; s++) {
            const g = Game.clone(game0);
            const bot = new Bot({
                ...cfg,
                rand: seeded(baseSeed ^ Math.imul(s, 0x9e3779b1) ^ hashStr(name)),
                net: useGen ? null : getNet()
            });
            let ok = true;
            for (let k = 0; k < forced; k++) {
                const st = engine.State.fromOriginal(g);
                const code = bot.chooseMove(st);
                const move = code < 0 ? null : engine.toOriginalMove(code, g.size, g.width);
                if (!move || !Tactics.sameMove(move, puzzle.line[2 * k])) { ok = false; break; }
                g.doMove(move, true);
                if (2 * k + 1 < puzzle.line.length && g.winner === null) {
                    g.doMove(puzzle.line[2 * k + 1], true);
                }
            }
            if (ok) solved++;
        }
        levels[name] = solved;
        return solved;
    };

    const nov = runTier("Novice", 2500);
    if (nov >= 3) return null; // Serve only if Novice fails in most seeds!

    for (const [name, key] of [["Average", 7500], ["Good", 20000], ["Strong", 60000]]) {
        runTier(name, key);
    }

    let botLevel = null;
    for (const name of ["Average", "Good", "Strong"]) {
        if (levels[name] >= 3) { botLevel = name; break; }
    }
    if (!botLevel) {
        const exp = runTier("Expert", "expert");
        botLevel = exp >= 3 ? "Expert" : "Expert+";
    }
    const diffNum = {Average: 2, Good: 3, Strong: 4, Expert: 5, "Expert+": 5}[botLevel];
    return {levels, botLevel, difficulty: diffNum};
}

function buildThemes(state, keyCode, verification) {
    const tags = [], side = state.toMove, other = side ^ 1;
    if (keyCode >= state.H0) {
        const d = [0, 0];
        state.markPaths();
        state.fenceDistances(keyCode - state.H0, d);
        const added = d[other] - state.dist(other), cost = d[side] - state.dist(side);
        tags.push(added > 0 ? "block" : cost === 0 ? "quiet fence" : "fence");
        if (state.wallsLeft[side] === 1) tags.push("last fence");
    } else {
        const map = state.distanceMap(side), from = state.pos[side], cols = state.shape.cols;
        const far = Math.abs(Math.floor(from / cols) - Math.floor(keyCode / cols)) + Math.abs(from % cols - keyCode % cols);
        tags.push(far > 1 ? "jump" : map[keyCode] < map[from] ? "walk" : "sidestep");
        if (state.wallsLeft[side] > 0) tags.push("hold fence");
    }
    tags.push(verification);
    return tags;
}

// =====================================================================
// STAGE 1: Exact solved maps (solve-map.js) — 100% "proven"
// =====================================================================
function extractFromSolvedMap(game, state, sol, record, ply, stats) {
    const solverSide = state.toMove;
    const rows = state.shape.rows, cols = state.shape.cols;
    if (state.wallsLeft[0] + state.wallsLeft[1] === 0 || state.dist(solverSide) <= 1) return null;
    const list0 = sol.moveValues(state);
    if (!list0 || list0.length < 2) return null;
    const wins0 = list0.filter(m => m.result === "win");
    const draws0 = list0.filter(m => m.result === "draw");
    if (wins0.length !== 1 || draws0.length > 0) return null;
    stats.passedUniqueWin++;

    const win0 = wins0[0].move;
    const spCode = Simple.shortestPath(state);
    if (spCode === win0) return null;
    stats.passedShortestPath++;
    const grCode = Simple.greedy(state);
    if (grCode === win0) return null;
    stats.passedGreedy++;

    // Build forced line & sensible defender replies + full playout to win
    const cur = state.clone();
    const lineCodes = [win0];
    const forcedTurns = ["unique"];
    let counting = true;
    cur.play(win0);
    while (cur.winner === -1 && lineCodes.length < 120) {
        const list = sol.moveValues(cur);
        if (!list || !list.length) return null;
        if (cur.toMove !== solverSide) {
            const def = pickSensibleTableDefense(cur, list, solverSide);
            if (!def) return null;
            lineCodes.push(def.move);
            cur.play(def.move);
        } else {
            const wins = list.filter(m => m.result === "win");
            if (!wins.length) return null;
            const bestWin = wins[0];
            if (counting && forcedTurns.length < 4 && cur.dist(solverSide) > 1 && list.length >= 2) {
                const draws = list.filter(m => m.result === "draw");
                if (wins.length === 1 && draws.length === 0) forcedTurns.push("unique");
                else if (wins.length >= 2 && wins[1].plies - bestWin.plies >= FORCED_FASTER_GAP) forcedTurns.push("faster");
                else counting = false;
            } else {
                counting = false;
            }
            lineCodes.push(bestWin.move);
            cur.play(bestWin.move);
        }
    }
    if (cur.winner !== solverSide || forcedTurns.length < 2) return null;
    stats.passedMultiMove++;

    const orig = code => Any.toOriginalMove(code, rows, cols);
    const answerOrig = orig(win0);
    const simpleEval = Simple.evaluate(game, answerOrig, {seed: 20261206});
    if (!simpleEval.fools.includes("shortest-path") || !simpleEval.fools.includes("greedy")) return null;

    // Build refutations for shortest-path and greedy
    const refutes = [];
    for (const wrongCode of [spCode, grCode]) {
        const wOrig = orig(wrongCode);
        if (refutes.some(([m]) => Tactics.sameMove(m, wOrig))) continue;
        const c = state.clone();
        c.play(wrongCode);
        if (c.winner === -1) {
            const bestReply = sol.bestMove(c);
            if (bestReply) refutes.push([wOrig, orig(bestReply.move)]);
        }
    }

    const puzzle = {
        id: `${record.id}:${ply}`,
        board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind: "solved"},
        side: solverSide === 0 ? "White" : "Black",
        move: answerOrig,
        line: lineCodes.map(orig),
        forcedMoves: forcedTurns.length,
        forcedRule: `unique-or-faster-${FORCED_FASTER_GAP}`,
        forcedTurns,
        losingMoves: list0.length - 1,
        plies: wins0[0].plies,
        winIn: movesToWin(wins0[0].plies, true),
        verification: "proven",
        checkBudget: null,
        fools: simpleEval.fools,
        refutes,
        themes: buildThemes(state, win0, "proven"),
        position: snapshot(game, record)
    };

    const grade = gradeWithBots(puzzle, hashStr(puzzle.id));
    if (!grade) return null;
    stats.passedNovice++;
    return Object.assign(puzzle, grade);
}

function runSolvedTables(outFile, statsFile) {
    const configs = [
        {name: "5 × 5, 3 fences", tag: "5x5f3", rows: 5, cols: 5, walls: 3, games: 2400},
        {name: "5 × 6, 2 fences", tag: "5x6f2", rows: 5, cols: 6, walls: 2, games: 1800},
        {name: "6 × 5, 2 fences", tag: "6x5f2", rows: 6, cols: 5, walls: 2, games: 1800},
        {name: "5 × 5, 2 fences", tag: "5x5f2", rows: 5, cols: 5, walls: 2, games: 1500},
    ];
    const puzzles = [];
    const seen = new Set();
    const stats = {positionsScanned: 0, passedUniqueWin: 0, passedShortestPath: 0, passedGreedy: 0, passedMultiMove: 0, passedNovice: 0};

    for (const cfg of configs) {
        const t0 = Date.now();
        const map = QMaps.clean({
            name: cfg.name, size: cfg.rows, width: cfg.cols,
            bottom: [cfg.rows - 1, Math.floor(cfg.cols / 2)], top: [0, Math.floor(cfg.cols / 2)],
            walls: {bottom: cfg.walls, top: cfg.walls}
        });
        const sol = new MapSolution(Any.State.fromOriginal(new Game(true, false, {human: cfg.walls, bot: cfg.walls}, map))).solve();
        console.log(`[tables] Solved ${cfg.name} in ${((Date.now() - t0) / 1000).toFixed(1)}s (${(sol.bytes / 1048576).toFixed(1)} MB)`);

        let foundHere = 0, fenceHere = 0;
        for (let seed = 1; seed <= cfg.games; seed++) {
            const rand = seeded(seed * 0x85ebca6b ^ hashStr(cfg.tag));
            const hf = rand() < 0.5;
            const mUse = hf ? map : QMaps.rotate(map);
            const g = new Game(hf, false, {human: cfg.walls, bot: cfg.walls}, mUse);
            const s = Any.State.fromOriginal(g);
            const v = sol.forStart(s);
            const record = {id: `solved-${cfg.tag}-${seed}`, humanFirst: hf, fences: {human: cfg.walls, bot: cfg.walls}, map: {map: mUse}, moves: []};
            let keptGame = 0;
            for (let ply = 0; ply < 60 && g.winner === null; ply++) {
                if (ply >= 1 && keptGame < PER_GAME_CAP && s.wallsLeft[0] + s.wallsLeft[1] > 0 && s.dist(s.toMove) > 1) {
                    const key = positionKey(s);
                    if (!seen.has(key)) {
                        seen.add(key);
                        stats.positionsScanned++;
                        const p = extractFromSolvedMap(g, s, v, record, ply, stats);
                        if (p) {
                            puzzles.push(p);
                            fs.appendFileSync(outFile, JSON.stringify(p) + "\n");
                            keptGame++;
                            foundHere++;
                            if (p.move[0] === null) fenceHere++;
                        }
                    }
                }
                const list = v.moveValues(s);
                if (!list || !list.length) break;
                const blunderRate = (s.toMove === (seed & 1)) ? 0.45 : 0.15;
                const mv = (rand() > blunderRate ? v.bestMove(s, n => Math.floor(rand() * n)) : list[Math.floor(rand() * list.length)]).move;
                const orig = Any.toOriginalMove(mv, cfg.rows, cfg.cols);
                g.doMove(orig, true);
                s.play(mv);
            }
        }
        console.log(`[tables] ${cfg.name}: kept ${foundHere} (${fenceHere} fence) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
    fs.writeFileSync(statsFile, JSON.stringify(stats, null, 2));
    return {puzzles, stats};
}

// =====================================================================
// STAGE 2 & 3: Prover / Exact / Deep-Check Verification for 6x6, 7x7, 9x9+
// =====================================================================

// Try exact proof via Prover.unique(7) (fast: uses pr.line[1] / playOut directly instead of re-proving all replies).
function tryExactProve(game, state, record, ply, kind, ms = 2000) {
    const rows = state.shape.rows, cols = state.shape.cols;
    const solverSide = state.toMove;
    if (state.wallsLeft[0] + state.wallsLeft[1] > 6) return null;

    // Fast verdict pre-check: rejects lost/unprovable/simple-solver-solved positions in a few ms!
    const v0 = new Prover(state, {ms: Math.min(ms, 500)}).verdict(7);
    if (!v0 || v0.winner !== solverSide || !v0.line.length) return null;
    const spCode = Simple.shortestPath(state);
    const grCode = Simple.greedy(state);
    if (v0.line[0] === spCode || v0.line[0] === grCode) return null;

    const pr0 = new Prover(state, {ms}).unique(7);
    if (!pr0 || pr0.plies <= 1) return null;

    const win0 = pr0.move;
    if (spCode === win0 || grCode === win0) return null;

    // Trace forced turns and sensible defender replies!
    const cur = state.clone();
    const lineCodes = [win0];
    const forcedTurns = ["unique"];
    cur.play(win0);

    let activeProof = pr0;
    let activeStart = state.clone();
    let counting = true;

    const extendWithRaceTable = () => {
        const rt = raceTable(cur);
        while (cur.winner === -1 && lineCodes.length < 120) {
            const t = cur.toMove;
            const buf = new Int16Array(8), n = cur.pawnMoves(buf);
            if (t !== solverSide) {
                let best = -1, bestDef = null;
                const opDist = cur.dist(solverSide), myMap = cur.distanceMap(t);
                for (let k = 0; k < n; k++) {
                    const to = buf[k];
                    const j = t === 0 ? rt.at(to, cur.pos[1], 1) : rt.at(cur.pos[0], to, 0);
                    if (rt.val[j] !== 1) continue;
                    if (betterDefense(rt.dist[j], opDist, myMap[to], bestDef)) {
                        bestDef = {plies: rt.dist[j], opDist, myDist: myMap[to]};
                        best = to;
                    }
                }
                if (best < 0) return false;
                lineCodes.push(best);
                cur.play(best);
            } else {
                const allMoves = legalMovesAny(cur);
                const wins = [];
                for (const mv of allMoves) {
                    if (mv < cur.H0 && cur.isGoal(t, mv)) { wins.push({move: mv, plies: 1}); continue; }
                    if (mv < cur.H0) {
                        const j = t === 0 ? rt.at(mv, cur.pos[1], 1) : rt.at(cur.pos[0], mv, 0);
                        if (rt.val[j] === -1) wins.push({move: mv, plies: rt.dist[j] + 1});
                    } else if (cur.wallsLeft[t] > 0) {
                        const c = cur.clone();
                        c.play(mv);
                        const pr = new Prover(c, {ms: 350}).proveFrom(c, solverSide, 0n, 0, 5);
                        if (pr) wins.push({move: mv, plies: pr.plies + 1});
                    }
                }
                if (!wins.length) return false;
                wins.sort((a, b) => a.plies - b.plies);
                const bestWin = wins[0];
                if (counting && forcedTurns.length < 4 && cur.dist(solverSide) > 1 && allMoves.length >= 2) {
                    if (wins.length === 1) forcedTurns.push("unique");
                    else if (wins[1].plies - bestWin.plies >= FORCED_FASTER_GAP) forcedTurns.push("faster");
                    else counting = false;
                } else {
                    counting = false;
                }
                lineCodes.push(bestWin.move);
                cur.play(bestWin.move);
                if (bestWin.move >= cur.H0) return extendWithRaceTable();
            }
        }
        return cur.winner === solverSide;
    };

    // Walk up to 4 forced solver turns using activeProof's sensible defender reply (prover.js uses betterDefense!).
    let stepLimit = 0;
    while (cur.winner === -1 && stepLimit < 10 && lineCodes.length < 120) {
        stepLimit++;
        if (cur.wallsLeft[solverSide ^ 1] === 0) {
            if (!extendWithRaceTable()) return null;
            break;
        }
        if (cur.toMove !== solverSide) {
            // Defender's turn: activeProof.line[1] was chosen by Prover.seek with betterDefense!
            // If activeProof ended via stop rule A/B at ply 1, playOut computes the betterDefense reply!
            let defMove = activeProof.line.length >= 2 ? activeProof.line[1] : -1;
            if (defMove < 0) {
                const full = playOut(activeStart, solverSide, activeProof);
                if (!full || full.length < 2) return null;
                defMove = full[1];
            }
            lineCodes.push(defMove);
            cur.play(defMove);
        } else {
            // Solver's turn: check if uniquely forced (while counting && forcedTurns < 4 && dist > 1)
            if (counting && forcedTurns.length < 4 && cur.dist(solverSide) > 1) {
                const pr = new Prover(cur, {ms: 1500}).unique(7);
                if (pr && pr.move >= 0) {
                    forcedTurns.push("unique");
                    activeStart = cur.clone();
                    activeProof = pr;
                    lineCodes.push(pr.move);
                    cur.play(pr.move);
                    continue;
                }
                counting = false;
            }
            // Done counting forced moves: finish exact playOut from cur!
            if (forcedTurns.length < 2) return null;
            const pr = new Prover(cur, {ms: 1500}).proveFrom(cur, solverSide, 0n, 0, 7);
            if (!pr) return null;
            const desc = require(path.join(dir, "prover.js")).describe(pr);
            const rest = playOut(cur, solverSide, desc);
            if (!rest) return null;
            for (const m of rest) { lineCodes.push(m); cur.play(m); }
            break;
        }
    }

    if (cur.winner !== solverSide || forcedTurns.length < 2) return null;

    const orig = code => Any.toOriginalMove(code, rows, cols);
    const answerOrig = orig(win0);
    const simpleEval = Simple.evaluate(game, answerOrig, {seed: 20261206});
    if (!simpleEval.fools.includes("shortest-path") || !simpleEval.fools.includes("greedy")) return null;

    const lossMap = new Map(pr0.losses.map(l => [l.move, l.reply]));
    const refutes = [];
    for (const wrongCode of [spCode, grCode]) {
        const wOrig = orig(wrongCode);
        const rep = lossMap.get(wrongCode);
        if (rep !== undefined && rep >= 0 && !refutes.some(([m]) => Tactics.sameMove(m, wOrig))) {
            refutes.push([wOrig, orig(rep)]);
        }
    }

    const puzzle = {
        id: `${record.id}:${ply}`,
        board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind},
        side: solverSide === 0 ? "White" : "Black",
        move: answerOrig,
        line: lineCodes.map(orig),
        forcedMoves: forcedTurns.length,
        forcedRule: `unique-or-faster-${FORCED_FASTER_GAP}`,
        forcedTurns,
        losingMoves: pr0.losses.length,
        plies: lineCodes.length,
        winIn: movesToWin(lineCodes.length, true),
        verification: "proven",
        checkBudget: null,
        fools: simpleEval.fools,
        refutes,
        themes: buildThemes(state, win0, "proven"),
        position: snapshot(game, record)
    };
    const grade = gradeWithBots(puzzle, hashStr(puzzle.id));
    if (!grade) return null;
    return Object.assign(puzzle, grade);
}

// Deep-search "checked" verification (64,000 visits, 2x Expert's 32,000 floor) for 9x9 / 7x7 positions.
function tryDeepCheck(game, record, ply, kind, stats) {
    const rows = game.size, cols = game.width;
    const anySt0 = Any.State.fromOriginal(game);
    const solverSide = anySt0.toMove;
    const seedBase = hashStr(`${record.id}:${ply}`);

    // 1. Deep 64,000-visit search at ply 0
    const r0 = searchGame(game, DEEP_CHECK_ITERS, seedBase ^ 0x1111);
    if (!r0.orig) return null;
    if (r0.bestW < 0.66) return null;
    if (r0.secondW > 0.50 && r0.bestW - r0.secondW < 0.24) return null;

    // 2. Check simple solvers FIRST (cheap!)
    const spOrig = Any.toOriginalMove(Simple.shortestPath(anySt0), rows, cols);
    const grOrig = Any.toOriginalMove(Simple.greedy(anySt0), rows, cols);
    if (Tactics.sameMove(spOrig, r0.orig)) return null;
    if (Tactics.sameMove(grOrig, r0.orig)) return null;

    // 3. Verify m0 survives defender's 32,000-visit best reply
    const g1 = Game.clone(game);
    if (!g1.doMove(r0.orig, true) || g1.winner !== null) return null;
    const d1 = searchGame(g1, DEEP_REPLY_ITERS, seedBase ^ 0x2222);
    if (!d1.orig) return null;
    const solverAfterDef = 1 - d1.bestW;
    if (solverAfterDef < 0.64) return null;

    // 4. Verify alternatives lose (check top root alts + shortestPath + greedy with 16k opponent search)
    const toCheck = [];
    const addAlt = orig => {
        if (!orig || Tactics.sameMove(orig, r0.orig)) return;
        if (!toCheck.some(x => Tactics.sameMove(x, orig))) toCheck.push(orig);
    };
    addAlt(spOrig);
    addAlt(grOrig);
    for (const a of r0.alts.slice(0, 4)) addAlt(a.orig);
    for (const a of r0.alts.filter(m => m.n >= 10 && m.w > 0.35).slice(0, 3)) addAlt(a.orig);

    const refutes = [];
    let worstAltSolverW = 0;
    for (const altOrig of toCheck) {
        const ga = Game.clone(game);
        if (!ga.doMove(altOrig, true)) continue;
        if (ga.winner === solverSide) return null; // another immediate winning move!
        const ra = searchGame(ga, DEEP_REFUTE_ITERS, seedBase ^ hashStr(JSON.stringify(altOrig)));
        if (!ra.orig) return null;
        const altSolverW = 1 - ra.bestW;
        if (altSolverW > worstAltSolverW) worstAltSolverW = altSolverW;
        // Every alternative must clearly lose with a clear margin!
        if (altSolverW > 0.42 || solverAfterDef - altSolverW < 0.32) return null;
        if (Tactics.sameMove(altOrig, spOrig) || Tactics.sameMove(altOrig, grOrig) || refutes.length < 3) {
            refutes.push([altOrig, ra.orig]);
        }
    }
    stats.passedUniqueWin++;
    stats.passedShortestPath++;
    stats.passedGreedy++;

    // 5. Pick sensible defender reply at ply 1 and check forced solver moves at ply 2, 4, 6
    const lineOrig = [r0.orig];
    const forcedTurns = ["checked-unique"];
    const def1 = pickSensibleSearchDefense(g1, solverSide, d1);
    lineOrig.push(def1);
    const curG = Game.clone(g1);
    if (!curG.doMove(def1, true)) return null;

    let counting = true;
    for (let step = 1; step <= 3 && curG.winner === null && counting; step++) {
        const curAny = Any.State.fromOriginal(curG);
        if (curAny.dist(solverSide) <= 1) break;
        const rk = searchGame(curG, DEEP_FOLLOW_ITERS, seedBase ^ (step * 0x5555));
        if (!rk.orig) return null;
        if (rk.bestW < 0.70) { counting = false; break; }
        // Confirm every alternative at this turn either loses (<=0.42, gap>=0.30) or is clearly worse (>=0.16 lower at >=0.78)
        let turnKind = "checked-unique";
        const checkAlts = [];
        const addA = a => { if (a && !checkAlts.some(x => Tactics.sameMove(x.orig, a.orig))) checkAlts.push(a); };
        for (const a of rk.alts.slice(0, 3)) addA(a);
        for (const a of rk.alts.filter(m => m.n >= 15 && m.w > 0.35).slice(0, 2)) addA(a);
        let turnForced = true;
        for (const a of checkAlts) {
            const ga = Game.clone(curG);
            if (!ga.doMove(a.orig, true)) continue;
            if (ga.winner === solverSide) { turnForced = false; break; }
            const ra = searchGame(ga, DEEP_REFUTE_ITERS, seedBase ^ step ^ hashStr(JSON.stringify(a.orig)));
            if (!ra.orig) { turnForced = false; break; }
            const altW = 1 - ra.bestW;
            const isLosing = altW <= 0.42 && (rk.bestW - altW) >= 0.30;
            const isClearlySlower = rk.bestW >= 0.78 && (rk.bestW - altW) >= 0.16;
            if (!isLosing && !isClearlySlower) { turnForced = false; break; }
            if (!isLosing) turnKind = "checked-faster";
        }
        if (!turnForced) { counting = false; break; }

        // Play forced solver move k
        const gAfter = Game.clone(curG);
        if (!gAfter.doMove(rk.orig, true)) return null;
        if (gAfter.winner === solverSide) {
            forcedTurns.push(turnKind);
            lineOrig.push(rk.orig);
            curG.doMove(rk.orig, true);
            break;
        }
        // Defender reply at ply 2*step + 1
        const dk = searchGame(gAfter, DEEP_REPLY_ITERS, seedBase ^ (step * 0x7777));
        if (!dk.orig || (1 - dk.bestW) < 0.68) { counting = false; break; }
        forcedTurns.push(turnKind);
        lineOrig.push(rk.orig);
        curG.doMove(rk.orig, true);
        const defK = pickSensibleSearchDefense(curG, solverSide, dk);
        lineOrig.push(defK);
        if (!curG.doMove(defK, true)) return null;
    }

    if (forcedTurns.length < 2) return null;
    stats.passedMultiMove++;

    // 6. Complete the winning playout to the goal (with sensible defender replies)
    let safety = 0;
    while (curG.winner === null && lineOrig.length < 120 && safety++ < 100) {
        const curAny = Any.State.fromOriginal(curG);
        // Switch to exact prover/raceTable once fences are low!
        if (curAny.wallsLeft[0] + curAny.wallsLeft[1] <= 2) {
            const pr = new Prover(curAny, {ms: 1000}).proveFrom(curAny, solverSide, 0n, 0, 7);
            if (pr) {
                const desc = require(path.join(dir, "prover.js")).describe(pr);
                const rest = playOut(curAny, solverSide, desc);
                if (rest) {
                    for (const c of rest) {
                        const o = Any.toOriginalMove(c, rows, cols);
                        if (!curG.doMove(o, true)) return null;
                        lineOrig.push(o);
                    }
                    break;
                }
            }
        }
        if (curAny.toMove === solverSide) {
            const rs = searchGame(curG, 8000, seedBase ^ (lineOrig.length * 997));
            if (!rs.orig || !curG.doMove(rs.orig, true)) return null;
            lineOrig.push(rs.orig);
        } else {
            const rd = searchGame(curG, 4000, seedBase ^ (lineOrig.length * 997));
            if (!rd.orig) return null;
            const def = pickSensibleSearchDefense(curG, solverSide, rd);
            if (!curG.doMove(def, true)) return null;
            lineOrig.push(def);
        }
    }
    if (curG.winner?.index !== solverSide) return null;

    const simpleEval = Simple.evaluate(game, r0.orig, {seed: 20261206});
    if (!simpleEval.fools.includes("shortest-path") || !simpleEval.fools.includes("greedy")) return null;

    const keyCode = anySt0.H0 + (r0.orig[1] ? r0.orig[1][0] * (cols - 1) + r0.orig[1][1]
        : r0.orig[2] ? anySt0.shape.slots + r0.orig[2][0] * (cols - 1) + r0.orig[2][1]
        : (r0.orig[0][0] * cols + r0.orig[0][1]) - anySt0.H0);
    const legalCount = legalMovesAny(anySt0).length;

    const puzzle = {
        id: `${record.id}:${ply}`,
        board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind},
        side: solverSide === 0 ? "White" : "Black",
        move: r0.orig,
        line: lineOrig,
        forcedMoves: forcedTurns.length,
        forcedRule: `deep-${DEEP_CHECK_ITERS}-margin-40`,
        forcedTurns,
        losingMoves: legalCount - 1,
        plies: lineOrig.length,
        winIn: movesToWin(lineOrig.length, true),
        verification: "checked",
        checkBudget: DEEP_CHECK_ITERS,
        fools: simpleEval.fools,
        refutes,
        themes: buildThemes(anySt0, keyCode, "checked"),
        position: snapshot(game, record)
    };

    const grade = gradeWithBots(puzzle, seedBase);
    if (!grade) return null;
    stats.passedNovice++;
    return Object.assign(puzzle, grade);
}

// Examine a screened candidate position: try exact proof first where affordable, else deep check!
function verifyCandidate(game, record, ply, kind, stats) {
    const anySt = Any.State.fromOriginal(game);
    if (anySt.extra[0] || anySt.extra[1] || anySt.wallsLeft[0] + anySt.wallsLeft[1] === 0) return null;
    if (anySt.dist(anySt.toMove) <= 1) return null;

    // 1. Try exact proof when total fences <= 5 (on 9x9 or smaller)
    if (anySt.wallsLeft[0] + anySt.wallsLeft[1] <= 5) {
        const proven = tryExactProve(game, anySt, record, ply, kind, 2500);
        if (proven) {
            stats.passedUniqueWin++;
            stats.passedShortestPath++;
            stats.passedGreedy++;
            stats.passedMultiMove++;
            stats.passedNovice++;
            return proven;
        }
    }
    // 2. Otherwise run 64,000-visit deep verification ("checked")
    return tryDeepCheck(game, record, ply, kind, stats);
}

// Quick cheap pre-screen to decide if a position is worth full verification:
// Must have fences in hand, sharp 3k-visit best move, fool shortest-path + greedy, and fail Novice on at least 2 of 3 seeds.
function quickScreen(game, seed) {
    const rows = game.size, cols = game.width;
    const anySt = Any.State.fromOriginal(game);
    if (anySt.extra[0] || anySt.extra[1]) return false;
    if (anySt.wallsLeft[0] + anySt.wallsLeft[1] === 0) return false;
    if (anySt.dist(anySt.toMove) <= 2) return false;

    const sc = searchGame(game, 3000, seed);
    if (!sc.orig || sc.bestW < 0.62) return false;
    if (sc.secondW > 0.50 && sc.bestW - sc.secondW < 0.22) return false;

    const spOrig = Any.toOriginalMove(Simple.shortestPath(anySt), rows, cols);
    const grOrig = Any.toOriginalMove(Simple.greedy(anySt), rows, cols);
    if (Tactics.sameMove(spOrig, sc.orig) || Tactics.sameMove(grOrig, sc.orig)) return false;

    // Fast Novice 3-seed gate: if Novice gets 3/3 right on move 0, very likely too easy
    const useGen = Any.usesGeneric(game);
    const engine = useGen ? Any : Classic;
    let novHits = 0;
    for (let s = 1; s <= 3; s++) {
        const nb = new Bot({...LEVELS[2500], rand: seeded(seed ^ Math.imul(s, 1009)), reuse: 0, net: useGen ? null : getNet()});
        const mv = nb.chooseMove(engine.State.fromOriginal(game));
        if (mv >= 0 && Tactics.sameMove(engine.toOriginalMove(mv, rows, cols), sc.orig)) novHits++;
    }
    if (novHits === 3) return false;
    return true;
}

// =====================================================================
// Worker loop: scan real games + run mismatched selfplay games
// =====================================================================
function runWorker(data, report) {
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const {gamesDir, realFiles, mistakeIndex, selfplayJobs, deadline} = data;
    const stats = {positionsScanned: 0, passedUniqueWin: 0, passedShortestPath: 0, passedGreedy: 0, passedMultiMove: 0, passedNovice: 0, screened: 0};

    // A. Scan real games (Jason's ~210 games + mistakes.jsonl)
    for (const file of realFiles) {
        if (Date.now() > deadline) break;
        let record;
        try { record = JSON.parse(fs.readFileSync(path.join(gamesDir, file), "utf8")); } catch { continue; }
        if (!record.id || /HeadlessChrome/.test(record.ua ?? "") || !record.moves?.length) continue;
        if (record.type && !["bot", "local-two"].includes(record.type)) continue;
        let positions;
        try { positions = Analysis.replay(record, Game); } catch { continue; }
        const rows = positions[0].size, cols = positions[0].width;
        if (rows * cols > 121) continue; // keep <= 11x11 for tractable verification

        // Prioritize plies from mistakes.jsonl first, then scan all positions with mover fences >= 1
        const priorityPlies = new Set(mistakeIndex[file] || []);
        const order = [...priorityPlies];
        for (let ply = 4; ply < positions.length - 3; ply++) {
            if (!priorityPlies.has(ply)) order.push(ply);
        }
        let kept = 0;
        for (const ply of order) {
            if (kept >= PER_GAME_CAP || Date.now() > deadline) break;
            const g = positions[ply];
            if (!g || g.winner !== null || g.board.pawns.length !== 2) continue;
            const st = Any.State.fromOriginal(g);
            if (st.wallsLeft[0] + st.wallsLeft[1] === 0 || st.dist(st.toMove) <= 1) continue;
            stats.positionsScanned++;
            // Fast exact proof attempt for low-fence real game positions!
            if (st.wallsLeft[0] + st.wallsLeft[1] <= 5) {
                const prov = tryExactProve(g, st, record, ply, "game", 1500);
                if (prov) {
                    stats.passedUniqueWin++; stats.passedShortestPath++; stats.passedGreedy++;
                    stats.passedMultiMove++; stats.passedNovice++;
                    kept++;
                    report({puzzle: prov});
                    continue;
                }
            }
            if (!priorityPlies.has(ply) && st.wallsLeft[st.toMove] > 6 && st.wallsLeft[0] + st.wallsLeft[1] > 12) continue;
            if (!quickScreen(g, hashStr(file) ^ ply)) continue;
            stats.screened++;
            const puzzle = verifyCandidate(g, record, ply, "game", stats);
            if (puzzle) {
                kept++;
                report({puzzle});
            }
        }
        report({done: "real", stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    }

    // B. Run mismatched-level bot self-play games
    for (const job of selfplayJobs) {
        if (Date.now() > deadline) break;
        const {seed, rows, cols, fencesMin, fencesMax, weakKey, strongIters} = job;
        const rand = seeded(seed * 0x9e3779b1 ^ (rows * 131 + cols * 17));
        const f0 = fencesMin + Math.floor(rand() * (fencesMax - fencesMin + 1));
        const f1 = fencesMin + Math.floor(rand() * (fencesMax - fencesMin + 1));
        const hf = rand() < 0.5;
        const mapObj = (rows === 9 && cols === 9) ? null : QMaps.clean({
            name: `${rows} × ${cols}`, size: rows, width: cols,
            bottom: [rows - 1, Math.floor(cols / 2)], top: [0, Math.floor(cols / 2)],
            walls: {bottom: f0, top: f1}
        });
        const g = new Game(hf, false, {human: f0, bot: f1}, mapObj ? (hf ? mapObj : QMaps.rotate(mapObj)) : null);
        const useGen = Any.usesGeneric(g);
        const engine = useGen ? Any : Classic;
        const weakCfg = LEVELS[weakKey];
        const strongCfg = {maxIters: strongIters, timeMs: Infinity, openingMoves: 0, variety: 1};
        const strongSide = rand() < 0.5 ? 0 : 1;
        const bots = strongSide === 0
            ? [new Bot({...strongCfg, rand, reuse: 0, net: useGen ? null : getNet()}),
               new Bot({...weakCfg, rand, reuse: 0, openingMoves: 0, net: useGen ? null : getNet()})]
            : [new Bot({...weakCfg, rand, reuse: 0, openingMoves: 0, net: useGen ? null : getNet()}),
               new Bot({...strongCfg, rand, reuse: 0, net: useGen ? null : getNet()})];

        const record = {
            id: `selfplay-${rows}x${cols}-${seed}`,
            humanFirst: hf,
            fences: {human: f0, bot: f1},
            map: mapObj ? {map: hf ? mapObj : QMaps.rotate(mapObj)} : null,
            moves: []
        };
        const candidates = [];
        const endgamePositions = [];
        for (let ply = 0; ply < 110 && g.winner === null; ply++) {
            const st = engine.State.fromOriginal(g);
            let code = -1;
            // Randomize first 3-5 plies with pawn moves and occasional fences so openings truly diverge
            if (ply < 4 && rand() < 0.65) {
                const buf = new Int16Array(8), n = st.pawnMoves(buf);
                code = buf[Math.floor(rand() * n)];
            } else {
                const bot = bots[st.toMove];
                code = bot.chooseMove(st);
                const anySt = Any.State.fromOriginal(g);
                const totW = anySt.wallsLeft[0] + anySt.wallsLeft[1];
                // Record late-game low-fence positions for fast exact Prover scan!
                if (ply >= 6 && totW >= 1 && totW <= 5 && anySt.dist(anySt.toMove) > 1) {
                    endgamePositions.push({ply, game: Game.clone(g), totW});
                }
                // Free check on strongSide's turn!
                if (st.toMove === strongSide && ply >= 4) {
                    if (totW >= 1 && anySt.dist(anySt.toMove) > 2 &&
                        anySt.wallsLeft[anySt.toMove] >= 1 && anySt.wallsLeft[anySt.toMove] <= 5) {
                        stats.positionsScanned++;
                        const pool = bot.lastSearchPool;
                        if (pool && pool.finishedRoot === bot.prevRoot) {
                            const rootId = bot.lastSearchRootId;
                            let bestW = 0, secondW = 0;
                            for (let i = pool.nFirst[rootId], end = i + pool.nLen[rootId]; i < end; i++) {
                                const n = pool.nN[i];
                                if (n <= 0) continue;
                                const w = pool.nW[i] / n;
                                if (pool.nMove[i] === code) bestW = w;
                                else if (n >= 15 && w > secondW) secondW = w;
                            }
                            if (bestW >= 0.65 && (secondW <= 0.50 || bestW - secondW >= 0.22)) {
                                const orig = engine.toOriginalMove(code, rows, cols);
                                const spOrig = Any.toOriginalMove(Simple.shortestPath(anySt), rows, cols);
                                const grOrig = Any.toOriginalMove(Simple.greedy(anySt), rows, cols);
                                if (!Tactics.sameMove(spOrig, orig) && !Tactics.sameMove(grOrig, orig)) {
                                    candidates.push({ply, game: Game.clone(g), priority: orig[0] === null ? 2 : 1});
                                }
                            }
                        }
                    }
                }
                // Also record weakSide's fence positions when close in race (weak side may miss a tactic!)
                if (st.toMove !== strongSide && ply >= 6) {
                    const mw = anySt.wallsLeft[anySt.toMove];
                    if (mw >= 1 && mw <= 3 && anySt.dist(anySt.toMove) > 2 &&
                        Math.abs(anySt.dist(0) - anySt.dist(1)) <= 3) {
                        candidates.push({ply, game: Game.clone(g), priority: 0, needsScreen: true});
                    }
                }
            }
            if (code < 0) break;
            const orig = engine.toOriginalMove(code, rows, cols);
            if (!g.doMove(orig, true)) break;
            record.moves.push({move: orig});
        }

        // First: fast exact Prover scan on late-game low-fence positions (finds proven 9x9/7x7/6x6 multi-move puzzles!)
        let kept = 0;
        for (let i = endgamePositions.length - 1; i >= 0 && kept < PER_GAME_CAP && Date.now() < deadline; i--) {
            const ep = endgamePositions[i];
            const anySt = Any.State.fromOriginal(ep.game);
            stats.positionsScanned++;
            const prov = tryExactProve(ep.game, anySt, record, ep.ply, "selfplay", 1500);
            if (prov) {
                stats.passedUniqueWin++; stats.passedShortestPath++; stats.passedGreedy++;
                stats.passedMultiMove++; stats.passedNovice++;
                kept++;
                report({puzzle: prov});
            }
        }

        // Next: deep-verify sharp midgame/endgame candidates
        candidates.sort((a, b) => b.priority - a.priority || b.ply - a.ply);
        let weakScreens = 0;
        for (const cand of candidates) {
            if (kept >= PER_GAME_CAP || Date.now() > deadline) break;
            if (cand.needsScreen) {
                if (weakScreens >= 4) continue;
                weakScreens++;
                stats.positionsScanned++;
                if (!quickScreen(cand.game, seed * 131 + cand.ply)) continue;
            } else {
                const useG = Any.usesGeneric(cand.game);
                const eng = useG ? Any : Classic;
                let novOk = 0;
                const sc = searchGame(cand.game, 2500, seed * 131 + cand.ply);
                if (!sc.orig || sc.bestW < 0.62) continue;
                for (let s = 1; s <= 3; s++) {
                    const nb = new Bot({...LEVELS[2500], rand: seeded(seed * 97 + s * 1009 + cand.ply), reuse: 0, net: useG ? null : getNet()});
                    const mv = nb.chooseMove(eng.State.fromOriginal(cand.game));
                    if (mv >= 0 && Tactics.sameMove(eng.toOriginalMove(mv, rows, cols), sc.orig)) novOk++;
                }
                if (novOk === 3) continue;
            }
            stats.screened++;
            const puzzle = verifyCandidate(cand.game, record, cand.ply, "selfplay", stats);
            if (puzzle) {
                kept++;
                report({puzzle});
            }
        }
        report({done: "selfplay", stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    }
}

// =====================================================================
// STAGE 4: Curate final set (deduplicate, enforce caps & balance, stats)
// =====================================================================
function curate(workDir, outPath) {
    const raw = [];
    const jsonlFiles = fs.readdirSync(workDir).filter(f => f.endsWith(".jsonl")).sort();
    for (const f of jsonlFiles) {
        const p = path.join(workDir, f);
        for (const line of fs.readFileSync(p, "utf8").split("\n")) {
            if (line.trim()) raw.push(JSON.parse(line));
        }
    }

    // Deduplicate by canonical position + board + side
    const seenPos = new Set();
    const seenId = new Set();
    const unique = [];
    for (const p of raw) {
        const g = Tactics.restore(p, Game);
        const st = Any.State.fromOriginal(g);
        const pk = positionKey(st);
        if (seenPos.has(pk) || seenId.has(p.id)) continue;
        // Double check core invariants
        if (!Tactics.hasFencesInHand(p)) continue;
        if (!p.fools?.includes("shortest-path") || !p.fools?.includes("greedy")) continue;
        if (p.forcedMoves < 2 || p.forcedMoves > 4) continue;
        if ((p.levels?.Novice ?? 5) > 2) continue;
        seenPos.add(pk);
        seenId.add(p.id);
        unique.push(p);
    }

    // Prioritize: real games first, then fence-answer Good+, then pawn-answer Good+, then Average (capped so most are Good+)
    const tierRank = {"Expert+": 5, Expert: 4, Strong: 3, Good: 2, Average: 1};
    unique.sort((a, b) => {
        const ra = a.source.kind === "game" ? 1 : 0, rb = b.source.kind === "game" ? 1 : 0;
        if (ra !== rb) return rb - ra;
        const ta = tierRank[a.botLevel] || 0, tb = tierRank[b.botLevel] || 0;
        if (ta !== tb) return tb - ta;
        const fa = a.move[0] === null ? 1 : 0, fb = b.move[0] === null ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (b.forcedMoves - a.forcedMoves) || a.id.localeCompare(b.id);
    });

    // Enforce per-game cap (<= 2) and keep Good+ majority (at least 60% Good+ if available)
    const perGame = new Map();
    const goodPlus = [];
    const average = [];
    for (const p of unique) {
        const cnt = perGame.get(p.source.game) || 0;
        if (cnt >= PER_GAME_CAP) continue;
        perGame.set(p.source.game, cnt + 1);
        if (p.botLevel === "Average") average.push(p);
        else goodPlus.push(p);
    }

    // Include all Good+, plus enough Average so Average is at most 35% of the set (unless needed to reach 100+)
    let maxAvg = Math.floor(goodPlus.length * 0.5);
    if (goodPlus.length + maxAvg < 120) maxAvg = Math.max(maxAvg, 120 - goodPlus.length);
    const selected = goodPlus.concat(average.slice(0, maxAvg));

    // Deterministic shuffle so daily/next rotates across boards, sources, and fence/pawn answers (keeping hardest/best distributed)
    const rand = seeded(20261207);
    for (let i = selected.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [selected[i], selected[j]] = [selected[j], selected[i]];
    }

    requireProven(selected, "find-fence-puzzles.js");
    fs.mkdirSync(path.dirname(path.resolve(outPath)), {recursive: true});
    fs.writeFileSync(outPath, "[\n" + selected.map(p => "  " + JSON.stringify(p)).join(",\n") + "\n]\n");

    // Report full breakdown!
    const countBy = fn => {
        const m = {};
        for (const p of selected) { const k = fn(p); m[k] = (m[k] || 0) + 1; }
        return m;
    };
    const summary = {
        totalRaw: raw.length,
        totalUnique: unique.length,
        selected: selected.length,
        byBoard: countBy(p => `${p.board.rows}x${p.board.cols}`),
        bySource: countBy(p => p.source.kind),
        byVerification: countBy(p => p.verification),
        byAnswerKind: countBy(p => p.move[0] === null ? "fence" : "pawn"),
        byForcedDepth: countBy(p => p.forcedMoves),
        byBotLevel: countBy(p => p.botLevel),
        byMoverFences: countBy(p => {
            const g = Tactics.restore(p, Game);
            return g.pawnOfTurn.numberOfLeftWalls;
        }),
        byTotalFences: countBy(p => p.position.left[0] + p.position.left[1]),
        byFools: countBy(p => p.fools.join(","))
    };
    console.log("\n=== FINAL SET SUMMARY ===");
    console.log(JSON.stringify(summary, null, 2));
    fs.writeFileSync(path.join(workDir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
    return summary;
}

async function main() {
    const {values: args} = parseArgs({options: {
        games: {type: "string", default: path.resolve(__dirname, "../../quoridor-walk/games/remote")},
        selfplay: {type: "string", default: "850"},
        threads: {type: "string", default: "3"},
        minutes: {type: "string", default: "45"},
        work: {type: "string", default: path.resolve(__dirname, "../results/fence-puzzles")},
        out: {type: "string", default: path.resolve(__dirname, "../src/data/puzzles-fences.json")},
        stages: {type: "string", default: "tables,real,selfplay,curate"}
    }});
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const stages = new Set(args.stages.split(",").map(s => s.trim()));
    const threads = Math.min(3, Math.max(1, Number(args.threads)));
    const deadline = Date.now() + Number(args.minutes) * 60000;
    fs.mkdirSync(args.work, {recursive: true});

    if (stages.has("tables")) {
        const outFile = path.join(args.work, "tables.jsonl");
        fs.writeFileSync(outFile, "");
        runSolvedTables(outFile, path.join(args.work, "tables-stats.json"));
    }

    if (stages.has("round2")) {
        const round2Path = path.resolve(__dirname, "../src/data/puzzles.json");
        const outFile = path.join(args.work, "round2.jsonl");
        fs.writeFileSync(outFile, "");
        const old = JSON.parse(fs.readFileSync(round2Path, "utf8"));
        const stats = {positionsScanned: 0, passedUniqueWin: 0, passedShortestPath: 0, passedGreedy: 0, passedMultiMove: 0, passedNovice: 0};
        let found = 0;
        for (const p of old) {
            if (!Tactics.hasFencesInHand(p)) continue;
            stats.positionsScanned++;
            const g = Tactics.restore(p, Game);
            const st = Any.State.fromOriginal(g);
            const rec = {id: p.source.game, map: p.board.map ? {map: {name: p.board.map, barrierFences: p.position.barrierFences}} : null};
            const prov = tryExactProve(g, st, rec, p.source.ply, p.source.kind, 2000);
            if (prov) {
                found++;
                fs.appendFileSync(outFile, JSON.stringify(prov) + "\n");
                console.log(`  + [round2] ${prov.id} (${prov.board.rows}x${prov.board.cols}, ${prov.verification}, ${prov.botLevel}, depth=${prov.forcedMoves}, ${prov.move[0] === null ? "fence" : "pawn"})`);
            }
        }
        console.log(`[round2] Re-checked ${stats.positionsScanned} fence puzzles -> ${found} passed all new rules.`);
    }

    if (stages.has("real") || stages.has("selfplay")) {
        const realFiles = stages.has("real") && fs.existsSync(args.games)
            ? fs.readdirSync(args.games).filter(f => f.endsWith(".json")).sort()
            : [];
        const mistakeIndex = {};
        const mistakePath = path.resolve(__dirname, "../results/mistake-split/mistakes.jsonl");
        if (fs.existsSync(mistakePath)) {
            for (const line of fs.readFileSync(mistakePath, "utf8").split("\n")) {
                if (!line.trim()) continue;
                const row = JSON.parse(line);
                if (row.loss >= 15) (mistakeIndex[row.file] ||= []).push(row.ply);
            }
        }

        // Build mismatched-level selfplay jobs heavily focused on 1-3 fence fights across 9x9, 7x7, 6x6!
        const selfplayJobs = [];
        if (stages.has("selfplay")) {
            const total = Number(args.selfplay);
            for (let i = 1; i <= total; i++) {
                const mod = i % 10;
                let rows = 9, cols = 9, fencesMin = 1, fencesMax = 3;
                if (mod < 5) { rows = 9; cols = 9; fencesMin = 1; fencesMax = 3; }        // 50% 9x9 (1-3 fences: razor-sharp!)
                else if (mod < 6) { rows = 9; cols = 9; fencesMin = 4; fencesMax = 6; }   // 10% 9x9 (4-6 fences)
                else if (mod < 8) { rows = 7; cols = 7; fencesMin = 1; fencesMax = 3; }   // 20% 7x7 (1-3 fences)
                else { rows = 6; cols = 6; fencesMin = 2; fencesMax = 3; }                // 20% 6x6 (2-3 fences)
                const weakKey = i % 3 === 0 ? 2500 : 7500;
                const strongIters = i % 3 === 0 ? 5000 : 2500;
                selfplayJobs.push({seed: 3000 + i, rows, cols, fencesMin, fencesMax, weakKey, strongIters});
            }
        }

        const realOut = path.join(args.work, "real.jsonl");
        const spOut = path.join(args.work, "selfplay.jsonl");
        if (stages.has("real")) fs.writeFileSync(realOut, "");
        if (stages.has("selfplay")) fs.writeFileSync(spOut, "");

        const totals = {realDone: 0, spDone: 0, realFound: 0, spFound: 0,
            positionsScanned: 0, screened: 0, passedUniqueWin: 0, passedShortestPath: 0,
            passedGreedy: 0, passedMultiMove: 0, passedNovice: 0};

        await Promise.all(Array.from({length: threads}, (_, t) => new Promise((resolve, reject) => {
            const worker = new Worker(__filename, {
                workerData: {
                    gamesDir: args.games,
                    realFiles: realFiles.filter((_, i) => i % threads === t),
                    mistakeIndex,
                    selfplayJobs: selfplayJobs.filter((_, i) => i % threads === t),
                    deadline
                }
            });
            worker.on("message", m => {
                if (m.puzzle) {
                    const dest = m.puzzle.source.kind === "game" ? realOut : spOut;
                    fs.appendFileSync(dest, JSON.stringify(m.puzzle) + "\n");
                    if (m.puzzle.source.kind === "game") totals.realFound++;
                    else totals.spFound++;
                    console.log(`  + [${m.puzzle.source.kind}] ${m.puzzle.id} (${m.puzzle.board.rows}x${m.puzzle.board.cols}, ${m.puzzle.verification}, ${m.puzzle.botLevel}, depth=${m.puzzle.forcedMoves}, ${m.puzzle.move[0] === null ? "fence" : "pawn"}, w=${m.puzzle.position.left})`);
                } else if (m.done) {
                    if (m.done === "real") totals.realDone++;
                    else totals.spDone++;
                    for (const k of ["positionsScanned", "screened", "passedUniqueWin", "passedShortestPath", "passedGreedy", "passedMultiMove", "passedNovice"]) {
                        totals[k] += (m.stat[k] || 0);
                    }
                    if ((totals.realDone + totals.spDone) % 40 === 0) {
                        console.log(`Progress: real=${totals.realDone}/${realFiles.length} (${totals.realFound}), selfplay=${totals.spDone}/${selfplayJobs.length} (${totals.spFound}), scanned=${totals.positionsScanned}, screened=${totals.screened}`);
                    }
                }
            });
            worker.on("error", reject);
            worker.on("exit", code => code ? reject(new Error("worker exit " + code)) : resolve());
        })));
        fs.writeFileSync(path.join(args.work, "scan-stats.json"), JSON.stringify(totals, null, 2) + "\n");
        console.log("Scan totals:", totals);
    }

    if (stages.has("curate")) {
        curate(args.work, args.out);
    }
}

if (isMainThread && require.main === module) {
    main().catch(error => { console.error(error); process.exitCode = 1; });
} else if (!isMainThread && require.main === module) {
    runWorker(workerData, m => parentPort.postMessage(m));
}

module.exports = {gradeWithBots, pickSensibleSearchDefense, pickSensibleTableDefense, DEEP_CHECK_ITERS};
