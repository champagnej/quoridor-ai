"use strict";

// Strict uniqueness checker, greedy-block filter, quiet-move classifier, stubborn defender selector,
// multi-move forced-line tracer, and app-bot tier grader for hard Quoridor tactics.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const srcDir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(srcDir, "engine-any.js"));
const Classic = require(path.join(srcDir, "engine.js"));
const Tactics = require(path.join(srcDir, "tactics.js"));
// These two helpers lived in the branch's tactics.js. The app keeps the live file, so the harness defines them itself.
Tactics.sameMove = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
Tactics.hasFencesInHand = puzzle => (puzzle?.position?.left?.[0] || 0) + (puzzle?.position?.left?.[1] || 0) > 0;
const Simple = require(path.join(srcDir, "simple-solvers.js"));
const Exact = require(path.join(srcDir, "exact.js"));
const {Prover, playOut, raceTable, describe, movesToWin} = require(path.join(srcDir, "prover.js"));
// Also from the branch's old prover.js: among losing replies, the slowest loss, then the longest winner route, then
// the shortest own route.
function betterDefense(plies, opDist, myDist, best) {
    if (!best) return true;
    if (plies !== best.plies) return plies > best.plies;
    if (opDist !== best.opDist) return opDist > best.opDist;
    return myDist < best.myDist;
}
const {Bot} = require(path.join(srcDir, "bot.js"));
const {Net} = require(path.join(srcDir, "neteval.js"));
const {Game} = require("./map-start.js").loadReferee(srcDir);

globalThis.self = globalThis;
if (!globalThis.QNetWeights) require(path.join(srcDir, "net-weights.js"));

const workerSrc = fs.readFileSync(path.join(srcDir, "worker.js"), "utf8");
const LEVELS = vm.compileFunction(workerSrc + "\nreturn LEVELS;", ["importScripts", "onmessage"])(() => {});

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

function origToAnyCode(state, orig) {
    const cols = state.shape.cols;
    if (orig[0] !== null) return orig[0][0] * cols + orig[0][1];
    if (orig[1] !== null) return state.H0 + orig[1][0] * (cols - 1) + orig[1][1];
    if (orig[2] !== null) return state.H0 + state.shape.slots + orig[2][0] * (cols - 1) + orig[2][1];
    return -1;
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

// Manhattan distance between a fence anchor cell and a pawn cell (lower = closer to pawn).
function fenceDistToCell(state, fenceId, cell) {
    const cols = state.shape.cols;
    const anchor = state.shape.anchors[fenceId];
    const ar = Math.floor(anchor / cols), ac = anchor % cols;
    const pr = Math.floor(cell / cols), pc = cell % cols;
    return Math.abs(ar - pr) + Math.abs(ac - pc);
}

// Greedy "block their shortest path" rule:
// Returns all legal fence codes that achieve the maximum positive opponent path-length increase,
// breaking ties by maximum net gain (opponent gain - own detour).
// If no fence increases the opponent's path, returns an empty Set.
function greedyBlockSet(state) {
    const side = state.toMove, other = side ^ 1;
    if (state.wallsLeft[side] <= 0) return new Set();
    const curOp = state.dist(other), curMy = state.dist(side);
    state.markPaths();
    const d = [0, 0];
    let maxGain = 0;
    const cands = [];
    for (let id = 0; id < state.fences.length; id++) {
        if (state.fences[id] || !state.fenceDistances(id, d)) continue;
        const gain = d[other] - curOp;
        if (gain > 0) {
            const netGain = gain - (d[side] - curMy);
            if (gain > maxGain) maxGain = gain;
            cands.push({code: state.H0 + id, id, gain, netGain});
        }
    }
    if (maxGain <= 0) return new Set();
    const top = cands.filter(c => c.gain === maxGain);
    const maxNet = Math.max(...top.map(c => c.netGain));
    return new Set(top.filter(c => c.netGain === maxNet).map(c => c.code));
}

// Single deterministic pick for the greedy "block their shortest path" rule:
// Maximizes opponent path increase, then net gain, then proximity to opponent pawn, then lowest id.
function greedyBlock(state) {
    const set = greedyBlockSet(state);
    if (!set.size) return -1;
    const oppCell = state.pos[state.toMove ^ 1];
    let best = -1, bestDist = Infinity;
    for (const code of set) {
        const dist = fenceDistToCell(state, code - state.H0, oppCell);
        if (dist < bestDist || (dist === bestDist && code < best)) {
            bestDist = dist;
            best = code;
        }
    }
    return best;
}

// Returns true if moveCode would be played by a simple/greedy first-move rule:
//   - shortest-path pawn step
//   - 1-ply greedy (max opDist - myDist)
//   - greedy "block their shortest path" rule (greedyBlock)
function isObviousFirstMove(state, moveCode) {
    if (moveCode < 0) return true;
    if (moveCode === Simple.shortestPath(state)) return true;
    if (moveCode === Simple.greedy(state)) return true;
    if (moveCode === greedyBlock(state)) return true;
    return false;
}

// Returns true if moveCode is a "quiet move" (not a shortest-path step and not an obvious block):
//   - Pawn move that does NOT reduce mover's shortest-path distance (sidestep, waiting move, detour jump).
//   - Fence move that does NOT immediately lengthen the opponent's shortest path (opGain <= 0:
//     preparatory / sealing / backup-cutting / route-guarding fence).
function isQuietMove(state, moveCode) {
    const side = state.toMove, other = side ^ 1;
    if (moveCode < state.H0) {
        if (state.isGoal(side, moveCode)) return false;
        const dm = state.distanceMap(side);
        return dm[moveCode] >= dm[state.pos[side]];
    }
    const id = moveCode - state.H0;
    if (state.wallsLeft[side] <= 0 || state.fences[id]) return false;
    const curOp = state.dist(other);
    const d = [0, 0];
    if (!state.fenceDistances(id, d)) return false;
    return d[other] <= curOp;
}

// Classify a forced solution line (the solver's forcedMoves turns in puzzle.line).
function classifySolution(game0, line, forcedMoves) {
    const g = Game.clone(game0);
    const st0 = Any.State.fromOriginal(g);
    const bothHold2Plus = st0.wallsLeft[0] >= 2 && st0.wallsLeft[1] >= 2;
    let fencesInSolution = 0;
    let pawnsInSolution = 0;
    let quietMoveCount = 0;
    let quietFenceCount = 0;
    let quietPawnCount = 0;
    let nonObviousCount = 0;
    const solverMoves = [];

    for (let ply = 0; ply < Math.min(line.length, 2 * forcedMoves - 1); ply++) {
        const mv = line[ply];
        if (ply % 2 === 0) {
            const st = Any.State.fromOriginal(g);
            const code = origToAnyCode(st, mv);
            const isFence = mv[0] === null;
            const quiet = isQuietMove(st, code);
            const obvious = isObviousFirstMove(st, code);
            if (isFence) fencesInSolution++;
            else pawnsInSolution++;
            if (quiet) {
                quietMoveCount++;
                if (isFence) quietFenceCount++;
                else quietPawnCount++;
            }
            if (!obvious) nonObviousCount++;
            solverMoves.push({ply, isFence, quiet, obvious});
        }
        if (!g.doMove(mv, true)) break;
    }

    return {
        bothHold2Plus,
        fencesInSolution,
        pawnsInSolution,
        mixedSolution: fencesInSolution >= 1 && pawnsInSolution >= 1,
        hasQuietMove: quietMoveCount > 0,
        quietMoveCount,
        quietFenceCount,
        quietPawnCount,
        nonObviousCount,
        qualifiesHardVariety: fencesInSolution >= 2 || quietMoveCount > 0,
        solverMoves
    };
}

// Run MCTS search on a Game position (Classic + Net on standard 9x9, Any elsewhere).
function searchGame(game, iters, seed, {scoreWeight = 0, scoreScale = 4} = {}) {
    const useGen = Any.usesGeneric(game);
    const engine = useGen ? Any : Classic;
    const state = engine.State.fromOriginal(game);
    const bot = new Bot({
        maxIters: iters, timeMs: Infinity, openingMoves: 0, reuse: 0, variety: 0,
        scoreWeight, scoreScale, rand: seeded(seed), net: useGen ? null : getNet()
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
    const strongAlts = alts.filter(m => m.n >= Math.max(12, iters * 0.008));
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

// Pick defender's most stubborn reply (longest resistance) with Jason's tie-break rules:
//   1. Avoid immediate 1-ply loss (when possible)
//   2. Best survival / resistance (within narrow tolerance of bestW)
//   3. Most lengthens solver's shortest path (opDist)
//   4. Most shortens defender's own shortest path (myDist) — never a backward step when an equal move exists
function pickStubbornDefender(game, solverSide, searchRes) {
    const anyState = Any.State.fromOriginal(game);
    const defSide = anyState.toMove;
    const curMyDist = anyState.dist(defSide);
    const rows = game.size, cols = game.width;

    // Exact race-table defense when neither side has fences (guaranteed longest exact resistance + tie-breaks).
    if (anyState.wallsLeft[0] === 0 && anyState.wallsLeft[1] === 0) {
        const rt = raceTable(anyState);
        const buf = new Int16Array(8), n = anyState.pawnMoves(buf);
        let best = -1, bestDef = null;
        const opDist = anyState.dist(solverSide), myMap = anyState.distanceMap(defSide);
        for (let k = 0; k < n; k++) {
            const to = buf[k];
            const j = defSide === 0 ? rt.at(to, anyState.pos[1], 1) : rt.at(anyState.pos[0], to, 0);
            if (rt.val[j] !== 1) continue;
            if (betterDefense(rt.dist[j], opDist, myMap[to], bestDef)) {
                bestDef = {plies: rt.dist[j], opDist, myDist: myMap[to]};
                best = to;
            }
        }
        if (best >= 0) return Any.toOriginalMove(best, rows, cols);
    }

    const bestW = searchRes.bestW;
    const hopeless = bestW <= 0.08;
    const tol = hopeless ? 0.025 : 0.015;
    const minVisits = hopeless ? 1 : Math.max(15, Math.floor(searchRes.bestN * 0.04));

    const cands = [];
    const seen = new Set();
    for (const m of searchRes.moves) {
        if (m.n < minVisits || m.w < bestW - tol) continue;
        const k = JSON.stringify(m.orig);
        if (!seen.has(k)) { seen.add(k); cands.push({orig: m.orig, w: m.w, n: m.n}); }
    }
    // When clearly lost, include all non-backward legal pawn moves so a forward step isn't missed by low visits.
    if (bestW <= 0.14) {
        const buf = new Int16Array(8), n = anyState.pawnMoves(buf);
        for (let i = 0; i < n; i++) {
            const orig = Any.toOriginalMove(buf[i], rows, cols);
            const k = JSON.stringify(orig);
            if (seen.has(k)) continue;
            const found = searchRes.moves.find(m => Tactics.sameMove(m.orig, orig));
            if (!found || found.w >= bestW - 0.04) {
                seen.add(k);
                cands.push({orig, w: found ? found.w : bestW - 0.01, n: found ? found.n : 0});
            }
        }
    }
    if (!cands.length && searchRes.orig) cands.push({orig: searchRes.orig, w: bestW, n: searchRes.bestN});

    let best = null, bk = null;
    for (const cand of cands) {
        const g1 = Game.clone(game);
        if (!g1.doMove(cand.orig, true)) continue;
        const st1 = Any.State.fromOriginal(g1);
        const notImm = st1.dist(solverSide) <= 1 ? 0 : 1;
        const opDist = st1.dist(solverSide);
        const myDist = st1.dist(defSide);
        const isBackwardPawn = cand.orig[0] !== null && myDist > curMyDist;
        // Bucket survival chance tightly when defender still has active counterplay (>0.08),
        // and collapse to 0 when hopeless so opDist and myDist decide cleanly.
        const wBucket = hopeless ? 0 : Math.floor((cand.w + 0.004) / 0.015);
        const key = {notImm, wBucket, opDist, notBackward: isBackwardPawn ? 0 : 1, myDist, w: cand.w};
        if (!bk ||
            key.notImm !== bk.notImm && key.notImm > bk.notImm ||
            key.notImm === bk.notImm && key.wBucket !== bk.wBucket && key.wBucket > bk.wBucket ||
            key.notImm === bk.notImm && key.wBucket === bk.wBucket && key.opDist !== bk.opDist && key.opDist > bk.opDist ||
            key.notImm === bk.notImm && key.wBucket === bk.wBucket && key.opDist === bk.opDist && key.notBackward !== bk.notBackward && key.notBackward > bk.notBackward ||
            key.notImm === bk.notImm && key.wBucket === bk.wBucket && key.opDist === bk.opDist && key.notBackward === bk.notBackward && key.myDist !== bk.myDist && key.myDist < bk.myDist ||
            key.notImm === bk.notImm && key.wBucket === bk.wBucket && key.opDist === bk.opDist && key.notBackward === bk.notBackward && key.myDist === bk.myDist && key.w > bk.w) {
            bk = key;
            best = cand;
        }
    }
    return best ? best.orig : searchRes.orig;
}

// Exact strict uniqueness check (for pawn-only endgames, small boards via exact.js, or low-fence Prover.unique).
// Returns {decided: true, unique: boolean, ...} if exact search settled it, or {decided: false} if too big / timed out.
function checkUniqueExact(game, {proverMs = 1500, exactMaxNodes = 1.2e6, exactTimeMs = 1500} = {}) {
    const state = Any.State.fromOriginal(game);
    const solverSide = state.toMove;
    const rows = game.size, cols = game.width;
    if (state.winner !== -1 || state.extra[0] || state.extra[1]) return {decided: true, unique: false, reason: "terminal-or-extra"};

    // Case 1: Both sides have 0 fences -> instant exact raceTable!
    if (state.wallsLeft[0] === 0 && state.wallsLeft[1] === 0) {
        const rt = raceTable(state);
        const buf = new Int16Array(8), n = state.pawnMoves(buf);
        if (n < 2) return {decided: true, unique: false, reason: "single-legal-move"};
        const wins = [];
        for (let i = 0; i < n; i++) {
            const to = buf[i];
            if (state.isGoal(solverSide, to)) { wins.push({code: to, plies: 1}); continue; }
            const j = solverSide === 0 ? rt.at(to, state.pos[1], 1) : rt.at(state.pos[0], to, 0);
            if (rt.val[j] === -1) wins.push({code: to, plies: rt.dist[j] + 1});
        }
        if (wins.length !== 1) return {decided: true, unique: false, method: "exact-race", winCount: wins.length};
        const winCode = wins[0].code;
        const winOrig = Any.toOriginalMove(winCode, rows, cols);
        const g1 = Game.clone(game);
        g1.doMove(winOrig, true);
        let reply = null;
        if (g1.winner === null) {
            const st1 = Any.State.fromOriginal(g1);
            const defSide = st1.toMove;
            const buf1 = new Int16Array(8), n1 = st1.pawnMoves(buf1);
            let best = -1, bestDef = null;
            const opDist = st1.dist(solverSide), myMap = st1.distanceMap(defSide);
            for (let k = 0; k < n1; k++) {
                const to = buf1[k];
                const j = defSide === 0 ? rt.at(to, st1.pos[1], 1) : rt.at(st1.pos[0], to, 0);
                if (rt.val[j] !== 1) continue;
                if (betterDefense(rt.dist[j], opDist, myMap[to], bestDef)) {
                    bestDef = {plies: rt.dist[j], opDist, myDist: myMap[to]};
                    best = to;
                }
            }
            if (best >= 0) reply = Any.toOriginalMove(best, rows, cols);
        }
        return {
            decided: true, unique: true, method: "exact", exactKind: "race-table",
            move: winOrig, moveCode: winCode, winRate: 1, maxAltWinRate: 0,
            plies: wins[0].plies, reply, refutes: [], losingMoves: n - 1
        };
    }

    // Case 2: Small board exact.js (<= 64 cells, <= 80 fences)
    if (state.shape.cells <= 64 && state.fences.length <= 80 && state.wallsLeft[0] + state.wallsLeft[1] <= 4) {
        const res = Exact.solve(state, {maxNodes: exactMaxNodes, timeMs: exactTimeMs});
        if (res && res.complete) {
            if (!res.moverWins || res.wins.length !== 1) {
                return {decided: true, unique: false, method: "exact", winCount: res.wins.length};
            }
            const winCode = res.wins[0];
            const winOrig = Any.toOriginalMove(winCode, rows, cols);
            const allMoves = legalMovesAny(state);
            return {
                decided: true, unique: true, method: "exact", exactKind: "exact-dfs",
                move: winOrig, moveCode: winCode, winRate: 1, maxAltWinRate: 0,
                reply: null, refutes: [], losingMoves: allMoves.length - 1
            };
        }
    }

    // Case 3: Prover.unique(7) when defender has 0 fences or total fences <= 3
    if (state.wallsLeft[solverSide ^ 1] === 0 || state.wallsLeft[0] + state.wallsLeft[1] <= 3) {
        const pr = new Prover(state, {ms: proverMs}).unique(7);
        if (pr && pr.move >= 0) {
            const winOrig = Any.toOriginalMove(pr.move, rows, cols);
            let reply = null;
            if (pr.line.length >= 2) {
                reply = Any.toOriginalMove(pr.line[1], rows, cols);
            } else {
                const full = playOut(state, solverSide, pr);
                if (full && full.length >= 2) reply = Any.toOriginalMove(full[1], rows, cols);
            }
            const lossMap = new Map(pr.losses.map(l => [l.move, l.reply]));
            const refutes = [];
            for (const wrongCode of [Simple.shortestPath(state), Simple.greedy(state), greedyBlock(state)]) {
                if (wrongCode < 0 || wrongCode === pr.move) continue;
                const rep = lossMap.get(wrongCode);
                const wOrig = Any.toOriginalMove(wrongCode, rows, cols);
                if (rep !== undefined && rep >= 0 && !refutes.some(([m]) => Tactics.sameMove(m, wOrig))) {
                    refutes.push([wOrig, Any.toOriginalMove(rep, rows, cols)]);
                }
            }
            return {
                decided: true, unique: true, method: "exact", exactKind: "prover",
                move: winOrig, moveCode: pr.move, winRate: 1, maxAltWinRate: 0,
                plies: pr.plies, reply, refutes, losingMoves: pr.losses.length, proof: pr
            };
        }
    }

    return {decided: false};
}

// Strong bounded-search strict uniqueness check:
// Verifies that the best move wins cleanly against a deep defender reply (winAfterDef >= minWin),
// and EVERY plausible alternative (top visited moves + all legal pawn moves + shortest-path + greedy + greedy-block)
// loses cleanly (altSolverW <= maxAltWin AND winAfterDef - altSolverW >= minGap).
function checkUniqueBounded(game, opts = {}) {
    const {
        rootIters = 48000,
        replyIters = 24000,
        refuteIters = 12000,
        borderlineRefuteIters = 24000,
        minRootWin = 0.64,
        minWinAfterDef = 0.64,
        maxAltWin = 0.45,
        minGap = 0.28,
        maxAlts = 8,
        seed = 20261207
    } = opts;

    const anySt = Any.State.fromOriginal(game);
    const solverSide = anySt.toMove;
    const rows = game.size, cols = game.width;
    if (anySt.winner !== -1 || anySt.extra[0] || anySt.extra[1]) {
        return {unique: false, method: "bounded-mcts", reason: "terminal-or-extra"};
    }

    const r0 = searchGame(game, rootIters, seed ^ 0x1111);
    if (!r0.orig) return {unique: false, method: "bounded-mcts", reason: "no-move"};
    if (r0.bestW < minRootWin) return {unique: false, method: "bounded-mcts", reason: "low-root-win", bestW: r0.bestW};
    if (r0.secondW > 0.56 && r0.bestW - r0.secondW < 0.18) {
        return {unique: false, method: "bounded-mcts", reason: "root-second-close", bestW: r0.bestW, secondW: r0.secondW};
    }

    // Play best move and verify survival against deep stubborn defender search (scoreWeight 0.2 for longest resistance).
    const g1 = Game.clone(game);
    if (!g1.doMove(r0.orig, true)) return {unique: false, method: "bounded-mcts", reason: "illegal-best"};
    let winAfterDef = 1;
    let reply = null;
    if (g1.winner === null) {
        const d1 = searchGame(g1, replyIters, seed ^ 0x2222, {scoreWeight: 0.2, scoreScale: 4});
        if (!d1.orig) return {unique: false, method: "bounded-mcts", reason: "no-reply"};
        winAfterDef = 1 - d1.bestW;
        if (winAfterDef < minWinAfterDef) {
            return {unique: false, method: "bounded-mcts", reason: "defender-holds", winAfterDef};
        }
        reply = pickStubbornDefender(g1, solverSide, d1);
    }

    // Gather comprehensive set of alternatives to refute:
    //   1. Simple baselines (shortest-path, greedy, greedy-block)
    //   2. All legal pawn moves (at most 5 — prevents missing any quiet pawn alternative)
    //   3. Top visited non-best moves from root search + any visited move with w >= 0.36
    const toCheck = [];
    const addAlt = orig => {
        if (!orig || Tactics.sameMove(orig, r0.orig)) return;
        if (!toCheck.some(x => Tactics.sameMove(x, orig))) toCheck.push(orig);
    };
    const spCode = Simple.shortestPath(anySt);
    const grCode = Simple.greedy(anySt);
    const gbCode = greedyBlock(anySt);
    const spOrig = spCode >= 0 ? Any.toOriginalMove(spCode, rows, cols) : null;
    const grOrig = grCode >= 0 ? Any.toOriginalMove(grCode, rows, cols) : null;
    const gbOrig = gbCode >= 0 ? Any.toOriginalMove(gbCode, rows, cols) : null;
    addAlt(spOrig);
    addAlt(grOrig);
    addAlt(gbOrig);

    const pBuf = new Int16Array(8), pLen = anySt.pawnMoves(pBuf);
    for (let i = 0; i < pLen; i++) addAlt(Any.toOriginalMove(pBuf[i], rows, cols));

    for (const a of r0.alts.slice(0, 6)) addAlt(a.orig);
    for (const a of r0.alts.filter(m => m.n >= 15 && m.w >= 0.36).slice(0, 4)) addAlt(a.orig);

    const checkList = toCheck.slice(0, Math.max(maxAlts, pLen + 3));
    const refutes = [];
    let maxAltWinRate = 0;

    for (const altOrig of checkList) {
        const ga = Game.clone(game);
        if (!ga.doMove(altOrig, true)) continue;
        if (ga.winner === solverSide) {
            return {unique: false, method: "bounded-mcts", reason: "second-immediate-win"};
        }
        let ra = searchGame(ga, refuteIters, seed ^ hashStr(JSON.stringify(altOrig)));
        if (!ra.orig) return {unique: false, method: "bounded-mcts", reason: "no-refute"};
        let altW = 1 - ra.bestW;
        // Escalate borderline alternatives to deeper search for high confidence.
        if (altW >= maxAltWin - 0.06 && altW <= maxAltWin + 0.08 && borderlineRefuteIters > refuteIters) {
            ra = searchGame(ga, borderlineRefuteIters, seed ^ 0x9999 ^ hashStr(JSON.stringify(altOrig)));
            if (!ra.orig) return {unique: false, method: "bounded-mcts", reason: "no-refute-deep"};
            altW = 1 - ra.bestW;
        }
        if (altW > maxAltWinRate) maxAltWinRate = altW;
        if (altW > maxAltWin || (winAfterDef - altW) < minGap) {
            return {
                unique: false, method: "bounded-mcts", reason: "alt-survives",
                winAfterDef, altW, altMove: altOrig
            };
        }
        if ((spOrig && Tactics.sameMove(altOrig, spOrig)) ||
            (grOrig && Tactics.sameMove(altOrig, grOrig)) ||
            (gbOrig && Tactics.sameMove(altOrig, gbOrig)) ||
            refutes.length < 3) {
            refutes.push([altOrig, ra.orig]);
        }
    }

    const moveCode = origToAnyCode(anySt, r0.orig);
    const legalCount = legalMovesAny(anySt).length;
    return {
        unique: true,
        method: "bounded-mcts",
        move: r0.orig,
        moveCode,
        winRate: winAfterDef,
        maxAltWinRate,
        reply,
        refutes,
        losingMoves: legalCount - 1,
        budget: {rootIters, replyIters, refuteIters}
    };
}

// Unified strict uniqueness check: tries exact proof first (if allowed), otherwise runs strong bounded MCTS.
function checkUniqueMove(game, opts = {}) {
    if (opts.allowExact !== false) {
        const exact = checkUniqueExact(game, opts);
        if (exact.decided) return exact;
    }
    return checkUniqueBounded(game, opts);
}

// Trace a full strictly-forced multi-move puzzle line from game0.
// Every counted forced solver move is strictly unique (verified by exact search or strong bounded MCTS).
// Defender always plays its most stubborn reply with Jason's tie-break rules.
// Finishes the full playout to the solver's goal so Tactics can replay the entire winning line.
function traceForcedLine(game0, opts = {}) {
    const {
        maxForced = 10,
        rootIters0 = 48000,
        rootItersFollow = 32000,
        replyIters = 24000,
        refuteIters = 12000,
        borderlineRefuteIters = 24000,
        minForced = 2,
        rejectObviousFirst = true,
        seed = 20261207
    } = opts;

    const st0 = Any.State.fromOriginal(game0);
    const solverSide = st0.toMove;
    const rows = game0.size, cols = game0.width;
    if (st0.winner !== -1 || st0.dist(solverSide) <= 1) return null;

    const curG = Game.clone(game0);
    const line = [];
    const forcedTurns = [];
    let firstCheck = null;

    for (let step = 0; step < maxForced && curG.winner === null; step++) {
        const curSt = Any.State.fromOriginal(curG);
        if (curSt.dist(solverSide) <= 1) break; // Final 1-step walk into goal is not counted as a tactical move.

        const check = checkUniqueMove(curG, {
            allowExact: true,
            proverMs: step === 0 ? 2000 : 1200,
            rootIters: step === 0 ? rootIters0 : rootItersFollow,
            replyIters,
            refuteIters,
            borderlineRefuteIters,
            minRootWin: step === 0 ? 0.64 : 0.66,
            minWinAfterDef: step === 0 ? 0.64 : 0.66,
            maxAltWin: 0.45,
            minGap: 0.28,
            seed: seed ^ Math.imul(step + 1, 0x9e3779b1)
        });

        if (!check.unique) {
            if (step === 0) return null;
            break;
        }
        if (step === 0) {
            if (rejectObviousFirst && isObviousFirstMove(curSt, check.moveCode)) return null;
            firstCheck = check;
        }

        forcedTurns.push(check.method === "exact" ? `exact:${check.exactKind}` : "bounded-unique");
        line.push(check.move);
        if (!curG.doMove(check.move, true)) return null;
        if (curG.winner !== null) break;

        // Play defender's stubborn reply
        let defMove = check.reply;
        if (!defMove) {
            const dRes = searchGame(curG, replyIters, seed ^ Math.imul(step + 1, 0x7f4a7c15), {scoreWeight: 0.2, scoreScale: 4});
            if (!dRes.orig) return null;
            defMove = pickStubbornDefender(curG, solverSide, dRes);
        }
        if (!defMove || !curG.doMove(defMove, true)) return null;
        line.push(defMove);
    }

    if (!firstCheck || forcedTurns.length < minForced) return null;

    // Complete the winning playout to the goal with sensible defender replies.
    let safety = 0;
    while (curG.winner === null && line.length < 140 && safety++ < 110) {
        const curAny = Any.State.fromOriginal(curG);
        if (curAny.wallsLeft[0] === 0 && curAny.wallsLeft[1] === 0) {
            const rt = raceTable(curAny);
            if (curAny.toMove === solverSide) {
                const mv = rt.best(curAny.pos[0], curAny.pos[1], solverSide);
                if (mv < 0) return null;
                const o = Any.toOriginalMove(mv, rows, cols);
                if (!curG.doMove(o, true)) return null;
                line.push(o);
            } else {
                const def = pickStubbornDefender(curG, solverSide, {bestW: 0, bestN: 0, moves: [], orig: null});
                if (!def || !curG.doMove(def, true)) return null;
                line.push(def);
            }
            continue;
        }
        if (curAny.wallsLeft[0] + curAny.wallsLeft[1] <= 2) {
            const pr = new Prover(curAny, {ms: 900}).proveFrom(curAny, solverSide, 0n, 0, 7);
            if (pr) {
                const rest = playOut(curAny, solverSide, describe(pr));
                if (rest) {
                    for (const c of rest) {
                        const o = Any.toOriginalMove(c, rows, cols);
                        if (!curG.doMove(o, true)) return null;
                        line.push(o);
                    }
                    break;
                }
            }
        }
        if (curAny.toMove === solverSide) {
            const rs = searchGame(curG, 8000, seed ^ (line.length * 997));
            if (!rs.orig || !curG.doMove(rs.orig, true)) return null;
            line.push(rs.orig);
        } else {
            const rd = searchGame(curG, 5000, seed ^ (line.length * 997), {scoreWeight: 0.2, scoreScale: 4});
            if (!rd.orig) return null;
            const def = pickStubbornDefender(curG, solverSide, rd);
            if (!def || !curG.doMove(def, true)) return null;
            line.push(def);
        }
    }
    if (curG.winner?.index !== solverSide) return null;

    const allExact = forcedTurns.every(t => t.startsWith("exact:"));
    return {
        move: firstCheck.move,
        moveCode: firstCheck.moveCode,
        line,
        forcedMoves: forcedTurns.length,
        forcedTurns,
        forcedRule: allExact ? "exact-unique" : `strict-unique-${rootIters0}-${refuteIters}`,
        verification: allExact ? "proven" : "checked",
        checkBudget: allExact ? null : rootIters0,
        losingMoves: firstCheck.losingMoves,
        plies: line.length,
        winIn: movesToWin(line.length, true),
        refutes: firstCheck.refutes,
        winRate: +firstCheck.winRate.toFixed(3),
        maxAltWinRate: +firstCheck.maxAltWinRate.toFixed(3)
    };
}

// Grade a puzzle against the app's exact bot levels from worker.js (5 seeds each).
// Tiers (per brief):
//   - Easy: Novice solves (>= 3/5)
//   - Medium: Novice fails (<= 2/5), Average solves (>= 3/5)
//   - Hard: Average fails (<= 2/5), and Expert solves (>= 3/5) in <= 2 s per move
//   - Expert: Expert fails (<= 2/5) or needs > 2 s on a move
function gradeWithAppBots(puzzle, baseSeed = 20261207, {seeds = 5} = {}) {
    const game0 = Tactics.restore(puzzle, Game);
    const useGen = Any.usesGeneric(game0);
    const engine = useGen ? Any : Classic;
    const forced = puzzle.forcedMoves;
    const levels = {};
    let expertMaxMoveMs = 0;

    const runTier = (name, key) => {
        const cfg = LEVELS[key];
        let solved = 0;
        const maxMoveMsPerSeed = [];
        for (let s = 1; s <= seeds; s++) {
            const g = Game.clone(game0);
            const bot = new Bot({
                ...cfg,
                rand: seeded(baseSeed ^ Math.imul(s, 0x9e3779b1) ^ hashStr(name)),
                net: useGen ? null : getNet()
            });
            let ok = true;
            let seedMaxMs = 0;
            for (let k = 0; k < forced; k++) {
                const st = engine.State.fromOriginal(g);
                const t0 = performance.now();
                const code = bot.chooseMove(st);
                const elapsed = performance.now() - t0;
                if (elapsed > seedMaxMs) seedMaxMs = elapsed;
                const move = code < 0 ? null : engine.toOriginalMove(code, g.size, g.width);
                if (!move || !Tactics.sameMove(move, puzzle.line[2 * k])) { ok = false; break; }
                g.doMove(move, true);
                if (2 * k + 1 < puzzle.line.length && g.winner === null) {
                    g.doMove(puzzle.line[2 * k + 1], true);
                }
            }
            maxMoveMsPerSeed.push(seedMaxMs);
            if (ok) solved++;
        }
        levels[name] = solved;
        if (name === "Expert") {
            maxMoveMsPerSeed.sort((a, b) => a - b);
            expertMaxMoveMs = Math.round(maxMoveMsPerSeed[Math.floor(maxMoveMsPerSeed.length / 2)]);
        }
        return solved;
    };

    const threshold = Math.ceil(seeds / 2);
    const nov = runTier("Novice", 2500);
    if (nov >= threshold) {
        return {levels, botLevel: "Novice", tier: "Easy", difficulty: 1, expertMoveMs: null};
    }
    const avg = runTier("Average", 7500);
    if (avg >= threshold) {
        return {levels, botLevel: "Average", tier: "Medium", difficulty: 2, expertMoveMs: null};
    }

    const good = runTier("Good", 20000);
    const strong = runTier("Strong", 60000);
    const expert = runTier("Expert", "expert");

    let botLevel;
    if (good >= threshold) botLevel = "Good";
    else if (strong >= threshold) botLevel = "Strong";
    else if (expert >= threshold) botLevel = "Expert";
    else botLevel = "Expert+";

    const isExpertTier = expert < threshold || expertMaxMoveMs > 2000;
    const tier = isExpertTier ? "Expert" : "Hard";
    const difficulty = isExpertTier ? 5 : (botLevel === "Good" ? 3 : botLevel === "Strong" ? 4 : 5);
    return {levels, botLevel, tier, difficulty, expertMoveMs: expertMaxMoveMs};
}

module.exports = {
    LEVELS,
    getNet,
    seeded,
    hashStr,
    positionKey,
    origToAnyCode,
    legalMovesAny,
    greedyBlockSet,
    greedyBlock,
    isObviousFirstMove,
    isQuietMove,
    classifySolution,
    searchGame,
    pickStubbornDefender,
    checkUniqueExact,
    checkUniqueBounded,
    checkUniqueMove,
    traceForcedLine,
    gradeWithAppBots
};
