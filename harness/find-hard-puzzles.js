"use strict";

// Multi-move hard 9x9 Quoridor tactics generator.
//   node harness/find-hard-puzzles.js [--stages real,corpus,selfplay,curate] [--threads 3]
//                                     [--minutes 35] [--corpus-limit 1200] [--selfplay 500]
//                                     [--work results/hard-puzzles] [--out src/data/puzzles-hard.json]
//                                     [--report docs/puzzles-hard-report.md]
//
// Sources (9x9 first):
//   1. Real games unpacked from results/mistake-split/mistakes.jsonl (+ optional --games dir).
//   2. Existing 9x9 self-play corpus in results/*.jsonl (~2,200 games).
//   3. Fresh mismatched 9x9 self-play (tight-fence 3-5/side + medium 5-8/side + full 10/side).
//
// Every kept puzzle:
//   - Every forced solver move is strictly unique (ONLY move that keeps the win: exact proof or
//     strong bounded MCTS with 48k root / 32k defender / 16k-32k refutation of all plausible alts + all pawns).
//   - Defender plays its most stubborn reply (longest resistance) with Jason's tie-break rules.
//   - First move is rejected if shortest-path, 1-ply greedy, or greedy "block their shortest path" picks it.
//   - Graded against the app's exact bot levels from worker.js (Novice, Average, Good, Strong, Expert, 5 seeds each).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");

const srcDir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(srcDir, "engine-any.js"));
const Classic = require(path.join(srcDir, "engine.js"));
const Analysis = require(path.join(srcDir, "analysis.js"));
const Tactics = require(path.join(srcDir, "tactics.js"));
const Simple = require(path.join(srcDir, "simple-solvers.js"));
const QMaps = require(path.join(srcDir, "maps.js"));
const {MapSolution} = require(path.join(srcDir, "solve-map.js"));
const {Prover, movesToWin} = require(path.join(srcDir, "prover.js"));
// Also from the branch's old prover.js: among losing replies, the slowest loss, then the longest winner route, then
// the shortest own route.
function betterDefense(plies, opDist, myDist, best) {
    if (!best) return true;
    if (plies !== best.plies) return plies > best.plies;
    if (opDist !== best.opDist) return opDist > best.opDist;
    return myDist < best.myDist;
}
const {Bot} = require(path.join(srcDir, "bot.js"));
const {snapshot} = require("./find-puzzles.js");
const {Game} = require("./map-start.js").loadReferee(srcDir);
const U = require("./puzzle-uniqueness.js");

const PER_GAME_CAP = 2;

function memUsedRatio() {
    return 1 - os.freemem() / os.totalmem();
}

function buildThemes(state, keyCode, verification, solInfo) {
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
    if (solInfo.fencesInSolution >= 2) tags.push("multi-fence");
    if (solInfo.mixedSolution) tags.push("mixed");
    if (solInfo.hasQuietMove) tags.push("quiet");
    if (solInfo.bothHold2Plus) tags.push("both-2+");
    tags.push(verification);
    return tags;
}

// Fast multi-move pre-screen (~180 ms) before committing to the full 48k/32k/16k verification.
// Checks that move 0 looks cleanly unique & non-obvious, AND that after defender's reply,
// move 1 ALSO looks unique (or exact race-table unique), avoiding spending full verify time on 1-move tactics.
function fastMultiScreen(game0, seed, requireMulti = true) {
    const st0 = Any.State.fromOriginal(game0);
    const solverSide = st0.toMove;
    if (st0.winner !== -1 || st0.extra[0] || st0.extra[1]) return null;
    if (st0.wallsLeft[0] + st0.wallsLeft[1] === 0 || st0.dist(solverSide) <= 2) return null;

    // Fast exact check when both sides have 0 fences won't happen here (wallsLeft >= 1),
    // so run a 4,000-iter root search.
    const r0 = U.searchGame(game0, 3500, seed ^ 0x101);
    if (!r0.orig || r0.bestW < 0.62) return null;
    const visitShare0 = r0.bestN / 3500;
    if (visitShare0 < 0.65 && (r0.secondW > 0.54 || r0.bestW - r0.secondW < 0.20)) return null;

    const code0 = U.origToAnyCode(st0, r0.orig);
    if (U.isObviousFirstMove(st0, code0)) return null;

    // Fast check of top-2 root alternatives + shortest-path at 1,800 iters
    const g1 = Game.clone(game0);
    if (!g1.doMove(r0.orig, true) || g1.winner !== null) return null;
    const d1 = U.searchGame(g1, 3000, seed ^ 0x202, {scoreWeight: 0.2});
    if (!d1.orig || (1 - d1.bestW) < 0.62) return null;

    const quickAlts = [];
    const addA = orig => { if (orig && !Tactics.sameMove(orig, r0.orig) && !quickAlts.some(x => Tactics.sameMove(x, orig))) quickAlts.push(orig); };
    for (const a of r0.alts.slice(0, 2)) addA(a.orig);
    const sp = Simple.shortestPath(st0);
    if (sp >= 0) addA(Any.toOriginalMove(sp, game0.size, game0.width));
    for (const alt of quickAlts) {
        const ga = Game.clone(game0);
        if (!ga.doMove(alt, true)) continue;
        if (ga.winner === solverSide) return null;
        const ra = U.searchGame(ga, 1800, seed ^ U.hashStr(JSON.stringify(alt)));
        if (!ra.orig || (1 - ra.bestW) > 0.48) return null;
    }

    if (!requireMulti) return {r0, d1};

    // Advance defender's stubborn reply and check that solver's move 1 ALSO looks unique!
    const def1 = U.pickStubbornDefender(g1, solverSide, d1);
    if (!def1 || !g1.doMove(def1, true) || g1.winner !== null) return null;
    const st2 = Any.State.fromOriginal(g1);
    if (st2.dist(solverSide) <= 1) return null;

    if (st2.wallsLeft[0] === 0 && st2.wallsLeft[1] === 0) {
        const ex = U.checkUniqueExact(g1);
        return (ex.decided && ex.unique) ? {r0, d1} : null;
    }

    const r2 = U.searchGame(g1, 3000, seed ^ 0x303);
    if (!r2.orig || r2.bestW < 0.63) return null;
    if (r2.bestN / 3000 < 0.60 && (r2.secondW > 0.54 || r2.bestW - r2.secondW < 0.18)) return null;

    // Quick check of top alt at move 1
    if (r2.alts.length) {
        const ga = Game.clone(g1);
        if (ga.doMove(r2.alts[0].orig, true)) {
            if (ga.winner === solverSide) return null;
            const ra = U.searchGame(ga, 1800, seed ^ 0x404);
            if (ra.orig && (1 - ra.bestW) > 0.49) return null;
        }
    }
    return {r0, d1};
}

// Full verification, classification, and app-bot grading of a candidate position.
function buildVerifiedPuzzle(game, record, ply, kind, opts = {}) {
    const anySt = Any.State.fromOriginal(game);
    const solverSide = anySt.toMove;
    const rows = game.size, cols = game.width;
    const id = `${record.id}:${ply}`;
    const seed = U.hashStr(id);

    const traced = U.traceForcedLine(game, {
        maxForced: opts.maxForced ?? 10,
        rootIters0: opts.rootIters0 ?? 48000,
        rootItersFollow: opts.rootItersFollow ?? 32000,
        replyIters: opts.replyIters ?? 24000,
        refuteIters: opts.refuteIters ?? 12000,
        borderlineRefuteIters: opts.borderlineRefuteIters ?? 24000,
        minForced: opts.minForced ?? 2,
        rejectObviousFirst: true,
        seed
    });
    if (!traced) return null;

    const solInfo = U.classifySolution(game, traced.line, traced.forcedMoves);
    const simpleEval = Simple.evaluate(game, traced.move, {seed: 20261207});
    const gbCode = U.greedyBlock(anySt);
    const gbOrig = gbCode >= 0 ? Any.toOriginalMove(gbCode, rows, cols) : null;
    const fools = [...simpleEval.fools];
    if (!gbOrig || !Tactics.sameMove(gbOrig, traced.move)) fools.push("greedy-block");

    const puzzle = {
        id,
        board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind},
        side: solverSide === 0 ? "White" : "Black",
        move: traced.move,
        line: traced.line,
        forcedMoves: traced.forcedMoves,
        forcedRule: traced.forcedRule,
        forcedTurns: traced.forcedTurns,
        losingMoves: traced.losingMoves,
        plies: traced.plies,
        winIn: traced.winIn,
        verification: traced.verification,
        checkBudget: traced.checkBudget,
        winRate: traced.winRate,
        maxAltWinRate: traced.maxAltWinRate,
        fencesInSolution: solInfo.fencesInSolution,
        pawnsInSolution: solInfo.pawnsInSolution,
        mixedSolution: solInfo.mixedSolution,
        hasQuietMove: solInfo.hasQuietMove,
        quietMoveCount: solInfo.quietMoveCount,
        bothHold2Plus: solInfo.bothHold2Plus,
        qualifiesHardVariety: solInfo.qualifiesHardVariety,
        fools,
        refutes: traced.refutes,
        themes: buildThemes(anySt, traced.moveCode, traced.verification, solInfo),
        position: snapshot(game, record)
    };

    const grade = U.gradeWithAppBots(puzzle, seed);
    return Object.assign(puzzle, grade);
}

// Try backward walk-back (ply - 2, ply - 4) to start a verified tactic at its earliest strictly forced move!
function tryWalkBack(positions, record, startPly, currentPuzzle, kind) {
    let best = currentPuzzle;
    let ply = startPly;
    for (let step = 0; step < 3; step++) {
        const prevPly = ply - 2;
        if (prevPly < 4) break;
        const gPrev = positions[prevPly];
        if (!gPrev || gPrev.winner !== null) break;
        const stPrev = Any.State.fromOriginal(gPrev);
        if (stPrev.wallsLeft[0] + stPrev.wallsLeft[1] === 0 || stPrev.dist(stPrev.toMove) <= 2) break;
        const screen = fastMultiScreen(gPrev, U.hashStr(`${record.id}:${prevPly}`), true);
        if (!screen) break;
        const earlier = buildVerifiedPuzzle(gPrev, record, prevPly, kind, {minForced: best.forcedMoves + 1});
        if (!earlier || earlier.forcedMoves <= best.forcedMoves) break;
        best = earlier;
        ply = prevPly;
    }
    return best;
}

// =====================================================================
// Exact solved tables stage (MapSolution) — 100% mathematically proven,
// strictly unique at every forced move (3-12 forced moves), heavy focus on
// bothHold2Plus, fencesInSolution >= 2, and Hard/Expert tiers.
// =====================================================================
function pickExactTableDefense(state, list, solverSide) {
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

function extractStrictTablePuzzle(game, state, sol, record, ply) {
    const solverSide = state.toMove;
    const rows = state.shape.rows, cols = state.shape.cols;
    if (state.wallsLeft[0] + state.wallsLeft[1] === 0 || state.dist(solverSide) <= 1) return null;

    const list0 = sol.moveValues(state);
    if (!list0 || list0.length < 2) return null;
    const wins0 = list0.filter(m => m.result === "win");
    const draws0 = list0.filter(m => m.result === "draw");
    if (wins0.length !== 1 || draws0.length > 0) return null;

    const win0 = wins0[0].move;
    if (U.isObviousFirstMove(state, win0)) return null;

    // Trace strictly unique forced moves (NO faster-win loophole, NO cap at 4!) + full exact playout.
    const cur = state.clone();
    const lineCodes = [win0];
    const forcedTurns = ["exact:table"];
    let counting = true;
    cur.play(win0);
    while (cur.winner === -1 && lineCodes.length < 140) {
        const list = sol.moveValues(cur);
        if (!list || !list.length) return null;
        if (cur.toMove !== solverSide) {
            const def = pickExactTableDefense(cur, list, solverSide);
            if (!def) return null;
            lineCodes.push(def.move);
            cur.play(def.move);
        } else {
            const wins = list.filter(m => m.result === "win");
            if (!wins.length) return null;
            const bestWin = wins[0];
            if (counting && forcedTurns.length < 12 && cur.dist(solverSide) > 1 && list.length >= 2) {
                const draws = list.filter(m => m.result === "draw");
                if (wins.length === 1 && draws.length === 0) forcedTurns.push("exact:table");
                else counting = false;
            } else {
                counting = false;
            }
            lineCodes.push(bestWin.move);
            cur.play(bestWin.move);
        }
    }
    if (cur.winner !== solverSide || forcedTurns.length < 3) return null;

    const orig = code => Any.toOriginalMove(code, rows, cols);
    const lineOrig = lineCodes.map(orig);
    const answerOrig = lineOrig[0];
    const solInfo = U.classifySolution(game, lineOrig, forcedTurns.length);

    // For smaller solved tables, require strong variety: bothHold2Plus OR 2+ fences in solution OR quiet move.
    if (!solInfo.bothHold2Plus && !solInfo.qualifiesHardVariety) return null;

    const simpleEval = Simple.evaluate(game, answerOrig, {seed: 20261207});
    const gbCode = U.greedyBlock(state);
    const gbOrig = gbCode >= 0 ? orig(gbCode) : null;
    const fools = [...simpleEval.fools];
    if (!gbOrig || !Tactics.sameMove(gbOrig, answerOrig)) fools.push("greedy-block");

    const refutes = [];
    for (const wrongCode of [Simple.shortestPath(state), Simple.greedy(state), gbCode]) {
        if (wrongCode < 0 || wrongCode === win0) continue;
        const wOrig = orig(wrongCode);
        if (refutes.some(([m]) => Tactics.sameMove(m, wOrig))) continue;
        const c = state.clone();
        c.play(wrongCode);
        if (c.winner === -1) {
            const rep = sol.bestMove(c);
            if (rep) refutes.push([wOrig, orig(rep.move)]);
        }
    }

    const id = `${record.id}:${ply}`;
    const puzzle = {
        id,
        board: {rows, cols, map: record.map?.map?.name ?? null},
        source: {game: record.id, ply, kind: "solved"},
        side: solverSide === 0 ? "White" : "Black",
        move: answerOrig,
        line: lineOrig,
        forcedMoves: forcedTurns.length,
        forcedRule: "exact-unique",
        forcedTurns,
        losingMoves: list0.length - 1,
        plies: lineOrig.length,
        winIn: movesToWin(lineOrig.length, true),
        verification: "proven",
        checkBudget: null,
        winRate: 1,
        maxAltWinRate: 0,
        fencesInSolution: solInfo.fencesInSolution,
        pawnsInSolution: solInfo.pawnsInSolution,
        mixedSolution: solInfo.mixedSolution,
        hasQuietMove: solInfo.hasQuietMove,
        quietMoveCount: solInfo.quietMoveCount,
        bothHold2Plus: solInfo.bothHold2Plus,
        qualifiesHardVariety: solInfo.qualifiesHardVariety,
        fools,
        refutes,
        themes: buildThemes(state, win0, "proven", solInfo),
        position: snapshot(game, record)
    };

    const grade = U.gradeWithAppBots(puzzle, U.hashStr(id));
    if (grade.tier === "Easy") return null; // Keep Easy small (9x9 corpus already covers Easy).
    return Object.assign(puzzle, grade);
}

function runSolvedTables(outFile, deadline) {
    const configs = [
        {name: "5 × 5, 3 fences", tag: "5x5f3", rows: 5, cols: 5, walls: 3, games: 2600, cap: 85},
        {name: "5 × 6, 2 fences", tag: "5x6f2", rows: 5, cols: 6, walls: 2, games: 2000, cap: 55},
        {name: "6 × 5, 2 fences", tag: "6x5f2", rows: 6, cols: 5, walls: 2, games: 2000, cap: 55},
        {name: "5 × 5, 2 fences", tag: "5x5f2", rows: 5, cols: 5, walls: 2, games: 1400, cap: 35},
    ];
    const seen = new Set();
    const totals = {Medium: 0, Hard: 0, Expert: 0, both2: 0, total: 0};

    for (const cfg of configs) {
        if (Date.now() > deadline) break;
        const t0 = Date.now();
        const map = QMaps.clean({
            name: cfg.name, size: cfg.rows, width: cfg.cols,
            bottom: [cfg.rows - 1, Math.floor(cfg.cols / 2)], top: [0, Math.floor(cfg.cols / 2)],
            walls: {bottom: cfg.walls, top: cfg.walls}
        });
        const sol = new MapSolution(Any.State.fromOriginal(new Game(true, false, {human: cfg.walls, bot: cfg.walls}, map))).solve();
        console.log(`[tables] Solved ${cfg.name} in ${((Date.now() - t0) / 1000).toFixed(1)}s (${(sol.bytes / 1048576).toFixed(1)} MB)`);

        let keptHere = 0;
        for (let seed = 1; seed <= cfg.games && keptHere < cfg.cap && Date.now() < deadline; seed++) {
            const rand = U.seeded(seed * 0x85ebca6b ^ U.hashStr(cfg.tag));
            const hf = rand() < 0.5;
            const mUse = hf ? map : QMaps.rotate(map);
            const g = new Game(hf, false, {human: cfg.walls, bot: cfg.walls}, mUse);
            const s = Any.State.fromOriginal(g);
            const v = sol.forStart(s);
            const record = {id: `solved-${cfg.tag}-h${seed}`, humanFirst: hf, fences: {human: cfg.walls, bot: cfg.walls}, map: {map: mUse}, moves: []};
            let keptGame = 0;
            for (let ply = 0; ply < 60 && g.winner === null; ply++) {
                if (ply >= 1 && keptGame < 1 && s.wallsLeft[0] + s.wallsLeft[1] > 0 && s.dist(s.toMove) > 1) {
                    const key = U.positionKey(s);
                    if (!seen.has(key)) {
                        seen.add(key);
                        const p = extractStrictTablePuzzle(g, s, v, record, ply);
                        if (p) {
                            fs.appendFileSync(outFile, JSON.stringify(p) + "\n");
                            keptGame++;
                            keptHere++;
                            totals.total++;
                            totals[p.tier] = (totals[p.tier] || 0) + 1;
                            if (p.bothHold2Plus) totals.both2++;
                            if (totals.total % 10 === 0 || p.tier === "Expert") {
                                console.log(`  + [tables] ${p.id} | ${p.tier} (${p.botLevel}) | forced=${p.forcedMoves} | w=${p.position.left} | fSol=${p.fencesInSolution} | quiet=${p.hasQuietMove ? "Y" : "N"}`);
                            }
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
        console.log(`[tables] ${cfg.name}: kept ${keptHere} in ${((Date.now() - t0) / 1000).toFixed(1)}s | totals=${JSON.stringify(totals)} | mem=${(memUsedRatio() * 100).toFixed(1)}%`);
    }
    return totals;
}

// =====================================================================
// Worker execution: scans assigned real games, corpus games, exact9, and fresh self-play jobs
// =====================================================================
async function runWorker(data, report) {
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const {realGames, realDeepGames, corpusJobs, exact9Jobs, selfplayJobs, deadline} = data;
    const seenPos = new Set();
    const stats = {
        positionsScanned: 0,
        fastPassed: 0,
        verified: 0,
        gamesDone: 0
    };

    const checkMemPause = async () => {
        if (memUsedRatio() > 0.76) {
            await new Promise(r => setTimeout(r, 1500));
        }
    };

    const processGamePositions = async (positions, record, kind, priorityPlies = []) => {
        const prioSet = new Set(priorityPlies);
        const order = [];
        for (const p of priorityPlies) {
            if (p >= 4 && p < positions.length - 4) order.push(p);
        }
        // Scan midgame-to-endgame positions (both sides!), focusing where fences are active.
        for (let ply = 10; ply < positions.length - 4; ply++) {
            if (!prioSet.has(ply)) order.push(ply);
        }

        let kept = 0;
        const usedPlies = [];
        for (const ply of order) {
            if (kept >= PER_GAME_CAP || Date.now() > deadline) break;
            if (usedPlies.some(u => Math.abs(u - ply) <= 6)) continue;
            const g = positions[ply];
            if (!g || g.winner !== null || g.board.pawns.length !== 2) continue;
            const st = Any.State.fromOriginal(g);
            const totW = st.wallsLeft[0] + st.wallsLeft[1];
            if (totW < 1 || totW > 14 || st.dist(st.toMove) <= 2) continue;
            // Skip heavily lopsided early fence leads where many moves win
            const myW = st.wallsLeft[st.toMove], opW = st.wallsLeft[st.toMove ^ 1];
            if (!prioSet.has(ply) && myW - opW >= 4 && totW >= 10) continue;

            const pk = U.positionKey(st);
            if (seenPos.has(pk)) continue;
            seenPos.add(pk);
            stats.positionsScanned++;

            const seed = U.hashStr(`${record.id}:${ply}`);
            // Quick 1,200-iter root probe before fastMultiScreen (skip boring/equal positions in ~18 ms)
            if (!prioSet.has(ply)) {
                if (totW <= 3 && Math.abs(st.dist(0) - st.dist(1)) >= 6) continue;
                const probe = U.searchGame(g, 1200, seed ^ 0x55);
                if (!probe.orig || probe.bestW < 0.60) continue;
                const share = probe.bestN / 1200;
                const tightBoth2 = myW >= 2 && opW >= 2 && Math.abs(st.dist(0) - st.dist(1)) <= 4;
                if (share < 0.62 && !(tightBoth2 && probe.bestW - probe.secondW >= 0.14)) continue;
                const probeCode = U.origToAnyCode(st, probe.orig);
                if (U.isObviousFirstMove(st, probeCode)) continue;
            }

            const fast = fastMultiScreen(g, seed, true);
            if (!fast) continue;
            stats.fastPassed++;

            let puzzle = buildVerifiedPuzzle(g, record, ply, kind, {minForced: 2});
            if (!puzzle) continue;
            // Walk backward to capture the earliest forced move of the sequence!
            puzzle = tryWalkBack(positions, record, ply, puzzle, kind);

            stats.verified++;
            kept++;
            usedPlies.push(puzzle.source.ply);
            report({puzzle});
        }
        stats.gamesDone++;
        if (stats.gamesDone % 15 === 0) await checkMemPause();
        report({done: kind, stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    };

    // 1. Real games (unpacked from mistakes.jsonl)
    for (const item of realGames) {
        if (Date.now() > deadline) break;
        let rec, positions;
        try {
            if (item.packed) {
                rec = await Analysis.unpackGame(item.packed);
                rec.id = item.id;
            } else {
                rec = item.record;
            }
            positions = Analysis.replay(rec, Game);
        } catch { continue; }
        if (!positions.length || positions[0].size !== 9 || positions[0].width !== 9) continue;
        await processGamePositions(positions, rec, "real", item.priorityPlies || []);
    }

    // 2. Existing 9x9 corpus games from results/*.jsonl
    for (const job of corpusJobs) {
        if (Date.now() > deadline) break;
        const g0 = new Game(true, false, {human: 10, bot: 10});
        const positions = [Game.clone(g0)];
        let ok = true;
        for (const code of job.moves) {
            const orig = Classic.toOriginalMove(code, 9, 9);
            if (!g0.doMove(orig, true)) { ok = false; break; }
            positions.push(Game.clone(g0));
        }
        if (!ok || positions.length < 18) continue;
        const record = {id: job.id, humanFirst: true, fences: {human: 10, bot: 10}, map: null, moves: []};
        await processGamePositions(positions, record, "corpus", []);
    }

    // 3. Fresh mismatched 9x9 self-play games (tight-fence 3-5, medium 5-8, full 10)
    for (const job of selfplayJobs) {
        if (Date.now() > deadline) break;
        const {seed, f0, f1, weakKey, strongIters, randPlies} = job;
        const rand = U.seeded(seed * 0x9e3779b1 ^ (f0 * 37 + f1 * 13));
        const hf = rand() < 0.5;
        const g = new Game(hf, false, {human: f0, bot: f1});
        const strongSide = rand() < 0.5 ? 0 : 1;
        const weakCfg = U.LEVELS[weakKey];
        const strongCfg = {maxIters: strongIters, timeMs: Infinity, openingMoves: 0, variety: 1, reuse: 0};
        const net = U.getNet();
        const bots = strongSide === 0
            ? [new Bot({...strongCfg, rand, net}), new Bot({...weakCfg, rand, reuse: 0, openingMoves: 0, net})]
            : [new Bot({...weakCfg, rand, reuse: 0, openingMoves: 0, net}), new Bot({...strongCfg, rand, net})];

        const record = {id: `selfplay-9x9-h${seed}`, humanFirst: hf, fences: {human: f0, bot: f1}, map: null, moves: []};
        const positions = [Game.clone(g)];
        const hotPlies = [];

        for (let ply = 0; ply < 110 && g.winner === null; ply++) {
            const st = Classic.State.fromOriginal(g);
            let code = -1;
            if (ply < randPlies && rand() < 0.7) {
                const buf = new Int16Array(8), n = st.pawnMoves(buf);
                code = buf[Math.floor(rand() * n)];
            } else {
                const bot = bots[st.toMove];
                code = bot.chooseMove(st);
                const anySt = Any.State.fromOriginal(g);
                const totW = anySt.wallsLeft[0] + anySt.wallsLeft[1];
                if (st.toMove === strongSide && ply >= 4 && totW >= 1 && anySt.dist(anySt.toMove) > 2) {
                    const pool = bot.lastSearchPool;
                    if (pool && pool.finishedRoot === bot.prevRoot) {
                        const rid = bot.lastSearchRootId;
                        let bestW = 0, bestN = 0, secondW = 0;
                        for (let i = pool.nFirst[rid], end = i + pool.nLen[rid]; i < end; i++) {
                            const n = pool.nN[i];
                            if (n <= 0) continue;
                            const w = pool.nW[i] / n;
                            if (pool.nMove[i] === code) { bestW = w; bestN = n; }
                            else if (n >= 15 && w > secondW) secondW = w;
                        }
                        if (bestW >= 0.64 && (bestN / strongIters >= 0.68 || (secondW <= 0.50 && bestW - secondW >= 0.22))) {
                            const orig = Classic.toOriginalMove(code, 9, 9);
                            const anyCode = U.origToAnyCode(anySt, orig);
                            if (!U.isObviousFirstMove(anySt, anyCode)) {
                                hotPlies.push(ply);
                            }
                        }
                    }
                } else if (st.toMove !== strongSide && ply >= 6 && totW >= 2 && totW <= 10 &&
                    Math.abs(anySt.dist(0) - anySt.dist(1)) <= 3) {
                    // Weak side's tight tactical turn — weak bot may miss a forced win!
                    hotPlies.push(ply);
                }
            }
            if (code < 0) break;
            const orig = Classic.toOriginalMove(code, 9, 9);
            if (!g.doMove(orig, true)) break;
            record.moves.push({move: orig});
            positions.push(Game.clone(g));
        }

        // Verify hot plies directly (with backward walk-back!)
        let kept = 0;
        const usedPlies = [];
        for (const ply of hotPlies) {
            if (kept >= PER_GAME_CAP || Date.now() > deadline) break;
            if (usedPlies.some(u => Math.abs(u - ply) <= 6)) continue;
            const gPos = positions[ply];
            if (!gPos || gPos.winner !== null) continue;
            const st = Any.State.fromOriginal(gPos);
            const pk = U.positionKey(st);
            if (seenPos.has(pk)) continue;
            seenPos.add(pk);
            stats.positionsScanned++;

            const seedPos = U.hashStr(`${record.id}:${ply}`);
            const fast = fastMultiScreen(gPos, seedPos, true);
            if (!fast) continue;
            stats.fastPassed++;

            let puzzle = buildVerifiedPuzzle(gPos, record, ply, "selfplay", {minForced: 2});
            if (!puzzle) continue;
            puzzle = tryWalkBack(positions, record, ply, puzzle, "selfplay");

            stats.verified++;
            kept++;
            usedPlies.push(puzzle.source.ply);
            report({puzzle});
        }
        stats.gamesDone++;
        if (stats.gamesDone % 15 === 0) await checkMemPause();
        report({done: "selfplay", stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    }

    // 4. Direct exact Prover sweep on tight 9x9 positions (NO 1,200-iter MCTS gate — catches Strong/Expert 9x9!)
    for (const job of (exact9Jobs || [])) {
        if (Date.now() > deadline) break;
        const g0 = new Game(true, false, {human: 10, bot: 10});
        const positions = [Game.clone(g0)];
        let ok = true;
        for (const code of job.moves) {
            const orig = Classic.toOriginalMove(code, 9, 9);
            if (!g0.doMove(orig, true)) { ok = false; break; }
            positions.push(Game.clone(g0));
        }
        if (!ok || positions.length < 18) continue;
        const record = {id: job.id, humanFirst: true, fences: {human: 10, bot: 10}, map: null, moves: []};
        let kept = 0;
        const usedPlies = [];
        for (let ply = positions.length - 5; ply >= 14 && kept < 1 && Date.now() < deadline; ply--) {
            if (usedPlies.some(u => Math.abs(u - ply) <= 6)) continue;
            const g = positions[ply];
            if (!g || g.winner !== null) continue;
            const st = Any.State.fromOriginal(g);
            const totW = st.wallsLeft[0] + st.wallsLeft[1];
            if (totW < 1 || totW > 4 || st.dist(st.toMove) <= 2) continue;
            const pk = U.positionKey(st);
            if (seenPos.has(pk)) continue;
            seenPos.add(pk);
            stats.positionsScanned++;

            const v0 = new Prover(st, {ms: 350}).verdict(7);
            if (!v0 || v0.winner !== st.toMove || !v0.line.length) continue;
            if (U.isObviousFirstMove(st, v0.line[0])) continue;
            stats.fastPassed++;

            let puzzle = buildVerifiedPuzzle(g, record, ply, "exact9", {minForced: 3});
            if (!puzzle || puzzle.tier === "Easy") continue;
            puzzle = tryWalkBack(positions, record, ply, puzzle, "exact9");
            stats.verified++;
            kept++;
            usedPlies.push(puzzle.source.ply);
            report({puzzle});
        }
        stats.gamesDone++;
        if (stats.gamesDone % 25 === 0) await checkMemPause();
        report({done: "exact9", stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    }

    // 5. Real games deep sweep across 9x9, 7x7, 6x6, 5x5 from mistakes.jsonl (uses Prover + deep screen)
    for (const item of (realDeepGames || [])) {
        if (Date.now() > deadline) break;
        let rec, positions;
        try {
            rec = await Analysis.unpackGame(item.packed);
            rec.id = item.id;
            positions = Analysis.replay(rec, Game);
        } catch { continue; }
        if (!positions.length) continue;
        const rows = positions[0].size, cols = positions[0].width;
        if (rows * cols > 81) continue;
        let kept = 0;
        const usedPlies = [];
        for (let ply = 4; ply < positions.length - 4 && kept < PER_GAME_CAP && Date.now() < deadline; ply++) {
            if (usedPlies.some(u => Math.abs(u - ply) <= 5)) continue;
            const g = positions[ply];
            if (!g || g.winner !== null || g.board.pawns.length !== 2) continue;
            const st = Any.State.fromOriginal(g);
            const totW = st.wallsLeft[0] + st.wallsLeft[1];
            if (totW < 1 || totW > 10 || st.dist(st.toMove) <= 2) continue;
            const pk = U.positionKey(st);
            if (seenPos.has(pk)) continue;
            seenPos.add(pk);
            stats.positionsScanned++;

            let hit = false;
            if (totW <= 4) {
                const v0 = new Prover(st, {ms: 450}).verdict(7);
                if (v0 && v0.winner === st.toMove && v0.line.length && !U.isObviousFirstMove(st, v0.line[0])) hit = true;
            }
            if (!hit && rows === 9 && cols === 9 && st.wallsLeft[0] >= 2 && st.wallsLeft[1] >= 2) {
                const fast = fastMultiScreen(g, U.hashStr(`${rec.id}:${ply}`), true);
                if (fast) hit = true;
            }
            if (!hit) continue;
            stats.fastPassed++;
            const puzzle = buildVerifiedPuzzle(g, rec, ply, "real", {minForced: 2});
            if (!puzzle) continue;
            stats.verified++;
            kept++;
            usedPlies.push(puzzle.source.ply);
            report({puzzle});
        }
        stats.gamesDone++;
        report({done: "real-deep", stat: {...stats}});
        for (const k in stats) stats[k] = 0;
    }
}

// =====================================================================
// Curate final puzzle set & write markdown report
// =====================================================================
function curateAndReport(workDir, outPath, reportPath) {
    const raw = [];
    const jsonlFiles = fs.readdirSync(workDir).filter(f => f.endsWith(".jsonl")).sort();
    for (const f of jsonlFiles) {
        const full = path.join(workDir, f);
        for (const line of fs.readFileSync(full, "utf8").split("\n")) {
            if (line.trim()) raw.push(JSON.parse(line));
        }
    }

    // Deduplicate by position key and by ID, and verify core invariants.
    const seenPos = new Set();
    const seenId = new Set();
    const unique = [];
    for (const p of raw) {
        if (seenId.has(p.id)) continue;
        const g = Tactics.restore(p, Game);
        const st = Any.State.fromOriginal(g);
        const pk = U.positionKey(st);
        if (seenPos.has(pk)) continue;
        const code0 = U.origToAnyCode(st, p.move);
        if (U.isObviousFirstMove(st, code0)) continue;
        if ((p.forcedMoves || 0) < 2) continue;
        seenPos.add(pk);
        seenId.add(p.id);
        unique.push(p);
    }

    // Score puzzle richness so the best puzzles are selected within each tier & game cap.
    const richness = p => {
        let s = 0;
        if (p.board.rows === 9 && p.board.cols === 9) s += 50;
        if (p.forcedMoves >= 6) s += 35;
        else if (p.forcedMoves >= 3) s += 25 + p.forcedMoves * 2;
        if (p.bothHold2Plus) s += 20;
        if (p.fencesInSolution >= 2) s += 22;
        if (p.hasQuietMove) s += 18;
        if (p.mixedSolution) s += 12;
        if (p.source.kind === "real") s += 15;
        if (p.verification === "proven") s += 8;
        return s;
    };

    unique.sort((a, b) => richness(b) - richness(a) || a.id.localeCompare(b.id));

    // Enforce per-game cap (<= 2) and no two puzzles within 5 plies in the same game.
    const gamePlies = new Map();
    const eligible = [];
    for (const p of unique) {
        const list = gamePlies.get(p.source.game) || [];
        if (list.length >= PER_GAME_CAP) continue;
        if (list.some(ply => Math.abs(ply - p.source.ply) <= 5)) continue;
        list.push(p.source.ply);
        gamePlies.set(p.source.game, list);
        eligible.push(p);
    }

    // Partition by tier.
    const byTier = {Easy: [], Medium: [], Hard: [], Expert: []};
    for (const p of eligible) {
        (byTier[p.tier] ||= []).push(p);
    }

    // For Hard & Expert, prioritize puzzles meeting the hard-tier variety rule (2+ fences in solution OR quiet move).
    for (const t of ["Hard", "Expert"]) {
        byTier[t].sort((a, b) =>
            (b.qualifiesHardVariety - a.qualifiesHardVariety) ||
            ((b.forcedMoves >= 3 ? 1 : 0) - (a.forcedMoves >= 3 ? 1 : 0)) ||
            richness(b) - richness(a) ||
            a.id.localeCompare(b.id));
    }
    for (const t of ["Medium", "Easy"]) {
        byTier[t].sort((a, b) =>
            ((b.forcedMoves >= 3 ? 1 : 0) - (a.forcedMoves >= 3 ? 1 : 0)) ||
            richness(b) - richness(a) ||
            a.id.localeCompare(b.id));
    }

    // Keep Easy small (at most 10, prefer 3+ forced moves).
    const selEasy = byTier.Easy.filter(p => p.forcedMoves >= 3).slice(0, 10);
    if (selEasy.length < Math.min(8, byTier.Easy.length)) {
        for (const p of byTier.Easy) {
            if (selEasy.length >= 8) break;
            if (!selEasy.includes(p)) selEasy.push(p);
        }
    }

    // Select Medium, Hard, Expert — keeping most puzzles at 3+ forced moves!
    const pickWith3PlusPreference = (arr, targetMin, cap) => {
        const threePlus = arr.filter(p => p.forcedMoves >= 3);
        const twoMove = arr.filter(p => p.forcedMoves === 2);
        const out = threePlus.slice(0, cap);
        if (out.length < targetMin) {
            out.push(...twoMove.slice(0, Math.min(twoMove.length, targetMin - out.length)));
        } else {
            // Allow at most 20% 2-move puzzles if they are especially rich (e.g. 2+ fences / quiet / both2+)
            const maxTwo = Math.floor(out.length * 0.22);
            const richTwo = twoMove.filter(p => p.qualifiesHardVariety && p.bothHold2Plus).slice(0, maxTwo);
            out.push(...richTwo.slice(0, Math.max(0, cap - out.length)));
        }
        return out;
    };

    const selExpert = pickWith3PlusPreference(byTier.Expert, 20, 60);
    // For Hard, keep hard-variety puzzles first (2+ fences or quiet move)
    const hardVariety = byTier.Hard.filter(p => p.qualifiesHardVariety);
    const hardOther = byTier.Hard.filter(p => !p.qualifiesHardVariety);
    let selHard = pickWith3PlusPreference(hardVariety, 50, 90);
    if (selHard.length < 45) {
        const extra = pickWith3PlusPreference(hardOther, 45 - selHard.length, 45 - selHard.length);
        selHard = selHard.concat(extra);
    }
    const selMedium = pickWith3PlusPreference(byTier.Medium, 50, 80);

    const selected = [...selExpert, ...selHard, ...selMedium, ...selEasy];

    // Deterministic interleave/shuffle so Daily & Next rotate nicely across tiers and motifs.
    const rand = U.seeded(20261207);
    for (let i = selected.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [selected[i], selected[j]] = [selected[j], selected[i]];
    }

    fs.mkdirSync(path.dirname(path.resolve(outPath)), {recursive: true});
    fs.writeFileSync(outPath, "[\n" + selected.map(p => "  " + JSON.stringify(p)).join(",\n") + "\n]\n");

    const countBy = (arr, fn) => {
        const m = {};
        for (const p of arr) { const k = fn(p); m[k] = (m[k] || 0) + 1; }
        return m;
    };
    const summary = {
        totalRaw: raw.length,
        totalUnique: unique.length,
        totalEligible: eligible.length,
        availableByTier: {
            Easy: byTier.Easy.length, Medium: byTier.Medium.length,
            Hard: byTier.Hard.length, Expert: byTier.Expert.length
        },
        selected: selected.length,
        byTier: countBy(selected, p => p.tier),
        byBotLevel: countBy(selected, p => p.botLevel),
        byBoard: countBy(selected, p => `${p.board.rows}x${p.board.cols}`),
        bySource: countBy(selected, p => p.source.kind),
        byVerification: countBy(selected, p => p.verification),
        byForcedMoves: countBy(selected, p => p.forcedMoves),
        forced3Plus: selected.filter(p => p.forcedMoves >= 3).length,
        forced3to5: selected.filter(p => p.forcedMoves >= 3 && p.forcedMoves <= 5).length,
        forced6Plus: selected.filter(p => p.forcedMoves >= 6).length,
        byFencesInSolution: countBy(selected, p => p.fencesInSolution),
        bothHold2Plus: selected.filter(p => p.bothHold2Plus).length,
        mixedSolution: selected.filter(p => p.mixedSolution).length,
        hasQuietMove: selected.filter(p => p.hasQuietMove).length,
        hardWithVariety: selected.filter(p => (p.tier === "Hard" || p.tier === "Expert") && p.qualifiesHardVariety).length,
        hardTotal: selected.filter(p => p.tier === "Hard" || p.tier === "Expert").length
    };

    fs.writeFileSync(path.join(workDir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");

    // Pick top 5 showcase puzzles (preferring Expert/Hard, 4+ forced moves, bothHold2Plus, 2+ fences or quiet move).
    const showcase = [...selected].sort((a, b) => {
        const score = p =>
            (p.tier === "Expert" ? 40 : p.tier === "Hard" ? 30 : 10) +
            Math.min(p.forcedMoves, 8) * 6 +
            (p.bothHold2Plus ? 18 : 0) +
            (p.fencesInSolution >= 2 ? 20 : 0) +
            (p.hasQuietMove ? 15 : 0) +
            (p.mixedSolution ? 12 : 0) +
            (p.source.kind === "real" ? 10 : 0);
        return score(b) - score(a) || a.id.localeCompare(b.id);
    }).slice(0, 5);

    const histTable = (title, colName, map) => {
        const keys = Object.keys(map).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
        const rows = keys.map(k => `| ${k} | ${map[k]} | ${((100 * map[k]) / Math.max(1, selected.length)).toFixed(1)}% |`);
        return `### ${title}\n\n| ${colName} | Count | Share |\n| --- | ---: | ---: |\n${rows.join("\n")}\n`;
    };

    const md = [
        "# Hard Multi-Move Quoridor Tactics Report",
        "",
        `- **Data file:** \`${path.relative(path.resolve(__dirname, ".."), path.resolve(outPath)).replace(/\\/g, "/")}\``,
        `- **Selected puzzles:** ${summary.selected} (from ${summary.totalRaw} verified raw candidates, ${summary.totalEligible} deduplicated/capped)`,
        `- **Verification method:** Strict uniqueness at every forced solver turn — exact proof (\`MapSolution\` / \`Prover.unique(7)\` / exact \`raceTable\`) where affordable, otherwise strong bounded MCTS (\`48,000\` root visits at move 0, \`32,000\` on follow-up turns, \`24,000\` defender reply with \`scoreWeight: 0.2\` + Jason's tie-break rules, and \`12,000\`–\`24,000\` refutation of top root alternatives + all legal pawn moves + shortest-path/greedy/greedy-block; winning move >= 64%, every alternative <= 45% with >= 28 pt gap).`,
        `- **First-move filter:** 100% reject shortest-path, 1-ply greedy, and greedy "block their shortest path" rules.`,
        "",
        "## Tier Counts",
        "",
        "| Tier | Rule | Selected | Available |",
        "| --- | --- | ---: | ---: |",
        `| Easy | Novice solves (>= 3/5) | ${summary.byTier.Easy || 0} | ${summary.availableByTier.Easy} |`,
        `| Medium | Novice fails, Average solves | ${summary.byTier.Medium || 0} | ${summary.availableByTier.Medium} |`,
        `| Hard | Average fails, Expert solves <= 2 s | ${summary.byTier.Hard || 0} | ${summary.availableByTier.Hard} |`,
        `| Expert | Expert fails (<= 2/5) or needs > 2 s | ${summary.byTier.Expert || 0} | ${summary.availableByTier.Expert} |`,
        "",
        "## Variety & Quality Breakdown",
        "",
        `- **9x9 boards:** ${summary.byBoard["9x9"] || 0} / ${summary.selected}`,
        `- **3+ forced solver moves:** ${summary.forced3Plus} / ${summary.selected} (${((100 * summary.forced3Plus) / Math.max(1, selected.length)).toFixed(1)}%) — **3–5 moves:** ${summary.forced3to5}, **6+ moves:** ${summary.forced6Plus}`,
        `- **Both sides hold 2+ fences:** ${summary.bothHold2Plus} / ${summary.selected} (${((100 * summary.bothHold2Plus) / Math.max(1, selected.length)).toFixed(1)}%)`,
        `- **Mixed pawn + fence solutions:** ${summary.mixedSolution} / ${summary.selected} (${((100 * summary.mixedSolution) / Math.max(1, selected.length)).toFixed(1)}%)`,
        `- **Contains a quiet move (non-shortest-path step or non-blocking fence):** ${summary.hasQuietMove} / ${summary.selected}`,
        `- **Hard + Expert using 2+ fences or quiet move:** ${summary.hardWithVariety} / ${summary.hardTotal}`,
        `- **Sources:** ${JSON.stringify(summary.bySource)}`,
        `- **Verification:** ${JSON.stringify(summary.byVerification)}`,
        `- **Weakest solving bot level:** ${JSON.stringify(summary.byBotLevel)}`,
        "",
        histTable("Forced Solver Moves Histogram", "Forced Moves", summary.byForcedMoves),
        histTable("Fences Used in Forced Solution Histogram", "Fences in Solution", summary.byFencesInSolution),
        "## Top 5 Highlighted Puzzles",
        "",
        "| Puzzle ID | Tier | Bot Level | Forced Moves | Start Fences (W,B) | Fences in Sol | Quiet? | Source |",
        "| --- | --- | --- | ---: | --- | ---: | --- | --- |",
        ...showcase.map(p =>
            `| \`${p.id}\` | ${p.tier} | ${p.botLevel} | ${p.forcedMoves} | ${p.position.left.join(", ")} | ${p.fencesInSolution} | ${p.hasQuietMove ? "yes" : "no"} | ${p.source.kind} |`),
        ""
    ].join("\n");

    if (reportPath) {
        fs.mkdirSync(path.dirname(path.resolve(reportPath)), {recursive: true});
        fs.writeFileSync(reportPath, md);
    }

    console.log("\n=== HARD PUZZLES SUMMARY ===");
    console.log(JSON.stringify(summary, null, 2));
    console.log("\nTop 5 puzzle IDs:", showcase.map(p => p.id));
    return {summary, showcase};
}

// =====================================================================
// Main CLI entry point
// =====================================================================
async function main() {
    const {values: args} = parseArgs({options: {
        stages: {type: "string", default: "real,corpus,selfplay,curate"},
        threads: {type: "string", default: "3"},
        minutes: {type: "string", default: "35"},
        "corpus-limit": {type: "string", default: "1400"},
        selfplay: {type: "string", default: "450"},
        work: {type: "string", default: path.resolve(__dirname, "../results/hard-puzzles")},
        out: {type: "string", default: path.resolve(__dirname, "../src/data/puzzles-hard.json")},
        report: {type: "string", default: path.resolve(__dirname, "../docs/puzzles-hard-report.md")},
        append: {type: "boolean", default: false},
        "sp-offset": {type: "string", default: "0"}
    }});

    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    const stages = new Set(args.stages.split(",").map(s => s.trim()));
    const threads = Math.min(3, Math.max(1, Number(args.threads)));
    const deadline = Date.now() + Number(args.minutes) * 60000;
    fs.mkdirSync(args.work, {recursive: true});

    if (stages.has("tables")) {
        const tablesOut = path.join(args.work, "tables.jsonl");
        if (!args.append) fs.writeFileSync(tablesOut, "");
        runSolvedTables(tablesOut, deadline);
    }

    if (stages.has("real") || stages.has("real-deep") || stages.has("corpus") || stages.has("exact9") || stages.has("selfplay")) {
        // Load real games from results/mistake-split/mistakes.jsonl
        const realGames = [];
        const realDeepGames = [];
        if (stages.has("real") || stages.has("real-deep")) {
            const mistakePath = path.resolve(__dirname, "../results/mistake-split/mistakes.jsonl");
            if (fs.existsSync(mistakePath)) {
                const byGame = new Map();
                const byGameAll = new Map();
                for (const line of fs.readFileSync(mistakePath, "utf8").split("\n")) {
                    if (!line.trim()) continue;
                    const row = JSON.parse(line);
                    const link = Analysis.parseLink(row.link.slice(row.link.indexOf("#")));
                    if (!link?.packed) continue;
                    if (stages.has("real") && row.size === "9x9") {
                        let entry = byGame.get(row.game);
                        if (!entry) {
                            entry = {id: `real-${row.code || row.game}`, packed: link.packed, priorityPlies: []};
                            byGame.set(row.game, entry);
                        }
                        if (row.loss >= 15) entry.priorityPlies.push(row.ply, row.ply + 1);
                    }
                    if (stages.has("real-deep") && !byGameAll.has(row.game)) {
                        byGameAll.set(row.game, {id: `real-${row.code || row.game}`, packed: link.packed});
                    }
                }
                realGames.push(...byGame.values());
                realDeepGames.push(...byGameAll.values());
            }
        }

        // Load 9x9 self-play corpus games from results/*.jsonl
        const corpusJobs = [];
        const exact9Jobs = [];
        if (stages.has("corpus") || stages.has("exact9")) {
            const resultsDir = path.resolve(__dirname, "../results");
            const files = fs.readdirSync(resultsDir).filter(f => f.endsWith(".jsonl")).sort();
            const prioFiles = [
                ...files.filter(f => /^(c1-|r[2-8]-)/.test(f)),
                ...files.filter(f => /^(f1-|f2|n[0-9])/.test(f))
            ];
            const limit = Number(args["corpus-limit"]);
            const allGames = [];
            for (const f of prioFiles) {
                const tag = f.replace(/\.jsonl$/, "");
                const lines = fs.readFileSync(path.join(resultsDir, f), "utf8").split("\n").filter(Boolean);
                lines.forEach((line, idx) => {
                    try {
                        const o = JSON.parse(line);
                        if (!Array.isArray(o.moves) || o.moves.length < 18) return;
                        const tight = o.wallsLeft && o.wallsLeft[0] <= 4 && o.wallsLeft[1] <= 4 ? 1 : 0;
                        allGames.push({id: `corpus-${tag}-${idx}`, moves: o.moves, tight});
                    } catch { /* skip malformed */ }
                });
            }
            const rand = U.seeded(20261207);
            for (let i = allGames.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1));
                [allGames[i], allGames[j]] = [allGames[j], allGames[i]];
            }
            allGames.sort((a, b) => b.tight - a.tight);
            if (stages.has("corpus")) corpusJobs.push(...allGames.slice(0, limit));
            if (stages.has("exact9")) exact9Jobs.push(...allGames.slice(0, limit));
        }

        // Build fresh mismatched 9x9 self-play jobs (10 fences/side & 7-9 fences/side so rich wall mazes form!)
        const selfplayJobs = [];
        if (stages.has("selfplay")) {
            const total = Number(args.selfplay);
            const offset = Number(args["sp-offset"]);
            for (let i = 1; i <= total; i++) {
                const seed = 7000 + offset + i;
                const mod = i % 10;
                let f0, f1, randPlies;
                if (mod < 7) {
                    // Standard 10-fence 9x9 games: build rich 12-18 wall mazes leading to sharp 2v2..5v5 endgames!
                    f0 = 10; f1 = 10;
                    randPlies = 4 + (i % 4);
                } else {
                    // 7-9 fence 9x9 games for extra variety
                    f0 = 7 + (i % 3);
                    f1 = 7 + ((i + 1) % 3);
                    randPlies = 4 + (i % 3);
                }
                const weakKey = (i % 3 === 0) ? 2500 : (i % 3 === 1) ? 7500 : 20000;
                const strongIters = (i % 3 === 2) ? 6000 : 3500;
                selfplayJobs.push({seed, f0, f1, weakKey, strongIters, randPlies});
            }
        }

        console.log(`Starting generation on ${threads} BelowNormal threads: real=${realGames.length}, realDeep=${realDeepGames.length}, corpus=${corpusJobs.length}, exact9=${exact9Jobs.length}, selfplay=${selfplayJobs.length}, budget=${args.minutes}m`);

        const realOut = path.join(args.work, "real.jsonl");
        const corpusOut = path.join(args.work, "corpus.jsonl");
        const exact9Out = path.join(args.work, "exact9.jsonl");
        const spOut = path.join(args.work, "selfplay.jsonl");
        if (!args.append) {
            if (stages.has("real") || stages.has("real-deep")) fs.writeFileSync(realOut, "");
            if (stages.has("corpus")) fs.writeFileSync(corpusOut, "");
            if (stages.has("exact9")) fs.writeFileSync(exact9Out, "");
            if (stages.has("selfplay")) fs.writeFileSync(spOut, "");
        }

        const totals = {
            realDone: 0, corpusDone: 0, exact9Done: 0, spDone: 0,
            found: 0, byTier: {Easy: 0, Medium: 0, Hard: 0, Expert: 0},
            positionsScanned: 0, fastPassed: 0
        };

        await Promise.all(Array.from({length: threads}, (_, t) => new Promise((resolve, reject) => {
            const worker = new Worker(__filename, {
                workerData: {
                    realGames: realGames.filter((_, i) => i % threads === t),
                    realDeepGames: realDeepGames.filter((_, i) => i % threads === t),
                    corpusJobs: corpusJobs.filter((_, i) => i % threads === t),
                    exact9Jobs: exact9Jobs.filter((_, i) => i % threads === t),
                    selfplayJobs: selfplayJobs.filter((_, i) => i % threads === t),
                    deadline
                }
            });
            worker.on("message", m => {
                if (m.puzzle) {
                    const p = m.puzzle;
                    const dest = p.source.kind === "real" ? realOut
                        : p.source.kind === "corpus" ? corpusOut
                        : p.source.kind === "exact9" ? exact9Out : spOut;
                    fs.appendFileSync(dest, JSON.stringify(p) + "\n");
                    totals.found++;
                    totals.byTier[p.tier] = (totals.byTier[p.tier] || 0) + 1;
                    console.log(`  + [${p.source.kind}] ${p.id} | ${p.tier} (${p.botLevel}) | forced=${p.forcedMoves} | w=${p.position.left} | fSol=${p.fencesInSolution} | quiet=${p.hasQuietMove ? "Y" : "N"} | ${p.verification}`);
                } else if (m.done) {
                    if (m.done === "real" || m.done === "real-deep") totals.realDone++;
                    else if (m.done === "corpus") totals.corpusDone++;
                    else if (m.done === "exact9") totals.exact9Done++;
                    else totals.spDone++;
                    totals.positionsScanned += (m.stat.positionsScanned || 0);
                    totals.fastPassed += (m.stat.fastPassed || 0);
                    const doneAll = totals.realDone + totals.corpusDone + totals.exact9Done + totals.spDone;
                    if (doneAll % 40 === 0) {
                        const memPct = (memUsedRatio() * 100).toFixed(1);
                        console.log(`Progress: real=${totals.realDone} corpus=${totals.corpusDone} exact9=${totals.exact9Done}/${exact9Jobs.length} sp=${totals.spDone}/${selfplayJobs.length} | found=${totals.found} ${JSON.stringify(totals.byTier)} | scanned=${totals.positionsScanned} fast=${totals.fastPassed} | mem=${memPct}%`);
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
        curateAndReport(args.work, args.out, args.report);
    }
}

if (isMainThread && require.main === module) {
    main().catch(error => { console.error(error); process.exitCode = 1; });
} else if (!isMainThread && require.main === module) {
    runWorker(workerData, m => parentPort.postMessage(m)).catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}

module.exports = {fastMultiScreen, buildVerifiedPuzzle, curateAndReport};
