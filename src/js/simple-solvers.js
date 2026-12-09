"use strict";

// Small, named baseline solvers used to verify that served tactics puzzles are non-trivial.
//   - shortestPath: steps along the mover's shortest path to the goal (pawn moves only).
//   - greedy: 1-ply lookahead picking the legal move (pawn or fence) that maximizes
//     (opponent shortest path - mover shortest path) after the move.
//   - novice: shallow MCTS search at the Novice bot's iteration budget (120 visits).
(function (root) {
const node = typeof module !== "undefined" && module.exports;

function shortestPath(state) {
    const side = state.toMove;
    const dm = state.distanceMap(side);
    const buf = new Int16Array(8), n = state.pawnMoves(buf);
    let best = -1, bestDist = Infinity;
    for (let i = 0; i < n; i++) {
        const to = buf[i];
        if (state.isGoal(side, to)) return to;
        const d = dm[to];
        if (d < bestDist || (d === bestDist && to < best)) {
            bestDist = d;
            best = to;
        }
    }
    return best;
}

function greedyScore(state, move, scratch) {
    const side = state.toMove, other = side ^ 1;
    if (move < state.H0) {
        if (state.isGoal(side, move)) return {score: Infinity, myDist: 0, isPawn: true};
        const c = scratch || state.clone();
        c.copyFrom(state);
        c.play(move);
        const myDist = c.dist(side), opDist = c.dist(other);
        return {score: opDist - myDist, myDist, isPawn: true};
    }
    const d = [0, 0];
    if (!state.fenceDistances(move - state.H0, d)) return null;
    return {score: d[other] - d[side], myDist: d[side], isPawn: false};
}

function greedy(state) {
    const side = state.toMove, other = side ^ 1;
    const buf = new Int16Array(8), n = state.pawnMoves(buf);
    const scratch = state.clone();
    let best = -1, bestScore = -Infinity, bestMyDist = Infinity, bestIsPawn = false;
    const consider = (move, score, myDist, isPawn) => {
        if (score > bestScore ||
            (score === bestScore && isPawn !== bestIsPawn && isPawn) ||
            (score === bestScore && isPawn === bestIsPawn && myDist < bestMyDist) ||
            (score === bestScore && isPawn === bestIsPawn && myDist === bestMyDist && move < best)) {
            best = move;
            bestScore = score;
            bestMyDist = myDist;
            bestIsPawn = isPawn;
        }
    };
    for (let i = 0; i < n; i++) {
        const to = buf[i];
        if (state.isGoal(side, to)) return to;
        scratch.copyFrom(state);
        scratch.play(to);
        const myDist = scratch.dist(side), opDist = scratch.dist(other);
        consider(to, opDist - myDist, myDist, true);
    }
    if (state.wallsLeft[side] > 0) {
        state.markPaths();
        const d = [0, 0];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id] || !state.fenceDistances(id, d)) continue;
            consider(state.H0 + id, d[other] - d[side], d[side], false);
        }
    }
    return best;
}

// Returns the maximum greedy 1-ply score across all legal moves, and the score of a specific move.
function greedyMargin(state, move) {
    const side = state.toMove, other = side ^ 1;
    const buf = new Int16Array(8), n = state.pawnMoves(buf);
    const scratch = state.clone();
    let maxScore = -Infinity;
    for (let i = 0; i < n; i++) {
        const to = buf[i];
        if (state.isGoal(side, to)) { maxScore = Infinity; break; }
        scratch.copyFrom(state);
        scratch.play(to);
        const sc = scratch.dist(other) - scratch.dist(side);
        if (sc > maxScore) maxScore = sc;
    }
    if (state.wallsLeft[side] > 0) {
        state.markPaths();
        const d = [0, 0];
        for (let id = 0; id < state.fences.length; id++) {
            if (state.fences[id] || !state.fenceDistances(id, d)) continue;
            const sc = d[other] - d[side];
            if (sc > maxScore) maxScore = sc;
        }
    }
    const chosen = greedyScore(state, move, scratch);
    return {maxScore, moveScore: chosen ? chosen.score : -Infinity};
}

function seeded(seed) {
    let x = (seed >>> 0) || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

// Shallow search at Novice budget (120 visits, deterministic with fixed seed).
// Takes a Game referee instance so it can pick Classic + Net on standard 9x9 or Any elsewhere.
let cachedNet = null;
function novice(game, {seed = 20261206, maxIters = 120, Bot: BotClass, Any, Classic, Net, weights} = {}) {
    const AnyMod = Any || (node ? require("./engine-any.js") : root.QEngineAny);
    const ClassicMod = Classic || (node ? require("./engine.js") : root.QEngine);
    const BotCtor = BotClass || (node ? require("./bot.js").Bot : root.QBot.Bot);
    const NetCtor = Net || (node ? require("./neteval.js").Net : root.QNet.Net);
    if (node && !globalThis.QNetWeights && !weights) {
        globalThis.self = globalThis;
        require("./net-weights.js");
    }
    const useGeneric = AnyMod.usesGeneric(game);
    const engine = useGeneric ? AnyMod : ClassicMod;
    if (!useGeneric && !cachedNet) cachedNet = new NetCtor(weights || globalThis.QNetWeights);
    const state = engine.State.fromOriginal(game);
    const bot = new BotCtor({
        maxIters,
        timeMs: Infinity,
        openingMoves: 0,
        reuse: 0,
        variety: 0,
        rand: seeded(seed),
        net: useGeneric ? null : cachedNet
    });
    const code = bot.chooseMove(state);
    return code < 0 ? null : engine.toOriginalMove(code, game.size, game.width);
}

// Evaluates all three named simple solvers on a Game position against the winning move (original move format).
// Returns {picks: {"shortest-path", greedy, novice}, fools: string[]}.
function evaluate(game, answerMove, opts = {}) {
    const AnyMod = opts.Any || (node ? require("./engine-any.js") : root.QEngineAny);
    const TacticsMod = opts.Tactics || (node ? require("./tactics.js") : root.QTactics);
    const state = AnyMod.State.fromOriginal(game);
    const rows = game.size, cols = game.width;
    const spCode = shortestPath(state);
    const grCode = greedy(state);
    const spMove = spCode < 0 ? null : AnyMod.toOriginalMove(spCode, rows, cols);
    const grMove = grCode < 0 ? null : AnyMod.toOriginalMove(grCode, rows, cols);
    const nvMove = novice(game, opts);
    const picks = {"shortest-path": spMove, greedy: grMove, novice: nvMove};
    const fools = [];
    for (const name of ["shortest-path", "greedy", "novice"]) {
        const m = picks[name];
        if (!m || TacticsMod.checkMove(game, m, answerMove) !== "correct") fools.push(name);
    }
    return {picks, fools};
}

const api = {shortestPath, greedy, greedyScore, greedyMargin, novice, evaluate};
if (node) module.exports = api;
else root.QSimpleSolvers = api;
})(typeof self !== "undefined" ? self : globalThis);
