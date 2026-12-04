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

function analyze(positions, searches, weights, report) {
    if (!positions.length) return;
    const Any = node ? require("./engine-any.js") : root.QEngineAny;
    const generic = Any.usesGeneric(positions[0]);
    const Q = generic ? Any : node ? require("./engine.js") : root.QEngine;
    const {Bot} = node ? require("./bot.js") : root.QBot;
    const {Net} = node ? require("./neteval.js") : root.QNet;
    let seed;
    // Seed each ply so the quick pass and the headless replay start from the same search.
    const rand = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    };
    // Each position gets a fresh search, with the evaluator used on that board.
    const bot = new Bot({net: generic ? null : new Net(weights), maxIters: searches, timeMs: Infinity, openingMoves: 0, reuse: 0, rand});
    positions.forEach((game, ply) => {
        const state = Q.State.fromOriginal(game);
        let bestMove = null, winRate, lines = [];
        if (state.winner === -1) {
            seed = ply + 1;
            const move = bot.chooseMove(state);
            if (move >= 0) bestMove = Q.toOriginalMove(move, game.size, game.width);
            winRate = bot.lastStats.winRate;
            lines = bot.topLines().map(line => ({...line,
                moves: line.moves.map(code => Q.toOriginalMove(code, game.size, game.width))}));
            // Exact endgames can choose a move without building a search tree.
            if (!lines.length && bestMove) lines = [{moves: [bestMove], visits: 0, winRate}];
        } else {
            winRate = Number(state.winner === (state.turn & 1));  // after a win, the side to move is the loser
        }
        const humanChance = game.pawnOfTurn.isHumanPlayer ? winRate : 1 - winRate;
        // Lines show your chance too, like the summary above them, whoever is to move.
        for (const line of lines) line.humanChance = game.pawnOfTurn.isHumanPlayer ? line.winRate : 1 - line.winRate;
        report({ply, bestMove, winRate, humanChance, lines});
    });
}

const api = {QUICK_SEARCHES, DEEP_SEARCHES, notation, replay, mistakeMark, analyze};
if (node) module.exports = api;
else root.QAnalysis = api;
})(typeof self !== "undefined" ? self : globalThis);
