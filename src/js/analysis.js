"use strict";

(function (root) {
const node = typeof module !== "undefined" && module.exports;
const QUICK_SEARCHES = 2000, DEEP_SEARCHES = 20000;
// Starting defaults, in percentage points lost by the mover.
const INACCURACY = 10, MISTAKE = 20, BLUNDER = 35;

function notation(move, rows = 9) {
    const [pawn, horizontal, vertical] = move;
    const [row, col] = pawn || horizontal || vertical;
    // A fence uses the square at its top-left anchor.
    return (pawn ? "" : horizontal ? "h" : "v") + "abcdefghijklmnopqrs"[col] + (rows - row);
}

// The map a saved game was played on, turned to the side he played (game records keep {map, side}), or null.
function recordMap(record) {
    const m = record.map;
    if (!m || !m.map) return null;
    const Maps = node ? require("./maps.js") : root.QMaps;
    return m.side === 2 ? Maps.rotate(m.map) : m.map;
}

function replay(record, Referee = Game) {
    const map = recordMap(record);
    // A map game whose record has no fences used the map's fence counts.
    const fences = record.fences || (map && map.walls ? {human: map.walls.bottom, bot: map.walls.top} : null);
    const game = new Referee(record.humanFirst, false, fences, map, record.headStart);
    const positions = [Referee.clone(game)];
    for (const {move} of record.moves) {
        if (game.winner !== null || !game.doMove(move, true)) {
            throw new Error("Invalid move at ply " + positions.length);
        }
        positions.push(Referee.clone(game));
    }
    return positions;
}

function mistakeMark(before, after, by) {
    const drop = (by === "human" ? before - after : after - before) * 100 + 1e-9;
    if (drop >= BLUNDER) return "??";
    if (drop >= MISTAKE) return "?";
    if (drop >= INACCURACY) return "?!";
    return "";
}

// A bot for analysis, with the evaluator used on that board, and a seeded random source.
function analysisBot(game, searches, weights) {
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const generic = Any.usesGeneric(game);
    const Q = generic ? Any : node ? require("./engine.js") : root.QEngine;
    const {Bot} = node ? require("./bot.js") : root.QBot;
    const {Net} = node ? require("./neteval.js") : root.QNet;
    const random = {seed: 1};
    const rand = () => {
        let seed = random.seed;
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        random.seed = seed;
        return (seed >>> 0) / 4294967296;
    };
    const bot = new Bot({net: generic ? null : new Net(weights), maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0, rand});
    return {bot, Q, random};
}

// One fresh search of one position: the best move, win chances and top lines.
function score({bot, Q, random}, game, seed, depth = 6) {
    const state = Q.State.fromOriginal(game);
    let bestMove = null, winRate, lines = [], solved = false;
    if (state.winner === -1) {
        random.seed = seed;
        const move = bot.chooseMove(state);
        if (move >= 0) bestMove = Q.toOriginalMove(move, game.size, game.width);
        winRate = bot.lastStats.winRate;
        solved = !!bot.lastStats.solved;
        // Lines are ranked by how much the search looked at them, like the bot's own pick, so a lower line can show a
        // slightly higher chance from fewer looks; share says how much (his question, 2026-12-04, 83% above 85%).
        const searched = Math.max(1, bot.lastStats.iters || 0);
        lines = bot.topLines(3, depth).map(line => ({...line, share: Math.min(1, line.visits / searched),
            moves: line.moves.map(code => Q.toOriginalMove(code, game.size, game.width))}));
        // Exact endgames can choose a move without building a search tree.
        if (!lines.length && bestMove) lines = [{moves: [bestMove], visits: 0, winRate}];
    } else {
        winRate = Number(state.winner === (state.turn & 1));  // after a win, the side to move is the loser
        solved = true;
    }
    const humanChance = game.pawnOfTurn.isHumanPlayer ? winRate : 1 - winRate;
    // Lines show your chance too, like the summary above them, whoever is to move.
    for (const line of lines) line.humanChance = game.pawnOfTurn.isHumanPlayer ? line.winRate : 1 - line.winRate;
    return {bestMove, winRate, humanChance, lines, solved};
}

// Your chance at each ply, with later searches correcting earlier ones (his ask, 2026-12-04: "when the best move is
// played, and the respective side win % goes down.. any way we can minimize this?"). Each ply is searched on its own,
// and the search after a move looks deeper down that line than the search before it, so going back from the end:
// a move as good as the best one (within NEAR_BEST) hands its chance back unchanged, and any other move can only
// have been as good or worse for whoever played it. So a best move never drops, and drops land on real mistakes.
// results[i] is {humanChance, bestMove, lines} or missing; moves[i] is {by, move}, played from position i.
const NEAR_BEST = 0.02;
function settle(results, moves) {
    const chances = results.map(result => result ? result.humanChance : undefined);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (let i = chances.length - 2; i >= 0; i--) {
        const result = results[i], after = chances[i + 1];
        if (!result || after === undefined || !moves[i]) continue;
        const {by, move} = moves[i];
        const top = result.lines?.[0], line = result.lines?.find(l => same(l.moves[0], move));
        const nearBest = same(result.bestMove, move) ||
            (top && line && Math.abs(line.humanChance - top.humanChance) <= NEAR_BEST);
        if (nearBest) chances[i] = after;
        else chances[i] = by === "human" ? Math.max(chances[i], after) : Math.min(chances[i], after);
    }
    return chances;
}

// backward goes from the last position to the first, like analysis usually does (his words, 2026-12-04: "analysis
// typically works backwards starting from the end"), so each settled chance is final when it arrives.
function analyze(positions, searches, weights, report, backward = false) {
    if (!positions.length) return;
    const bot = analysisBot(positions[0], searches, weights);
    const order = positions.map((game, ply) => ply);
    if (backward) order.reverse();
    // Seed each ply so the quick pass and the headless replay start from the same search, in either order.
    for (const ply of order) {
        const {bestMove, winRate, humanChance, lines} = score(bot, positions[ply], ply + 1);
        report({ply, bestMove, winRate, humanChance, lines});
    }
}

// Infinite analysis (his ask, 2026-12-04: "can infinite analysis be something you can toggle"): search one position
// again and again, doubling the searches each time, until the next search would pass nodeLimit tree nodes.
// The tree takes about 40 nodes a search (1 GB at 320,000 searches on his 19x19 game), so a phone must stop sooner.
const LIVE_SEARCHES = [40000, 80000, 160000, 320000, 640000, 1280000];
function deepen(game, weights, nodeLimit, report) {
    const bot = analysisBot(game, LIVE_SEARCHES[0], weights);
    let nodesPerSearch = 45;
    for (const searches of LIVE_SEARCHES) {
        if (searches * nodesPerSearch > nodeLimit) break;
        bot.bot.o.maxIters = searches;
        // Lines run as deep as the search trusts them, so the depth shown grows the longer it thinks.
        const result = score(bot, game, 1, 60);
        const pool = bot.bot.lastSearchPool;
        if (pool && !result.solved) nodesPerSearch = Math.max(1, pool.nodeCount / searches);
        report({searches, depth: result.lines[0]?.moves.length || 0, ...result});
        if (result.solved) break;
    }
}

const api = {QUICK_SEARCHES, DEEP_SEARCHES, LIVE_SEARCHES, notation, replay, mistakeMark, settle, analyze, deepen};
if (node) module.exports = api;
else root.QAnalysis = api;
})(typeof self !== "undefined" ? self : globalThis);
