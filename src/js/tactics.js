"use strict";

(function (root) {
    function sameMove(a, b) {
        if (!a || !b) return false;
        return a.every((cell, i) => cell === null ? b[i] === null :
            b[i] !== null && cell[0] === b[i][0] && cell[1] === b[i][1]);
    }

    function checkMove(game, move, answer) {
        if (game.winner !== null || (!move[0] && game.pawnOfTurn.numberOfLeftWalls <= 0) ||
            !game.isPossibleNextMove(move)) return "illegal";
        return sameMove(move, answer) ? "correct" : "wrong";
    }

    function hasFencesInHand(puzzle) {
        const left = puzzle?.position?.left;
        return Array.isArray(left) && ((left[0] || 0) + (left[1] || 0)) > 0;
    }

    function servedPuzzles(puzzles, fencesOnly = false) {
        return fencesOnly ? puzzles.filter(hasFencesInHand) : puzzles;
    }

    function forcedCount(puzzle) {
        return Math.max(1, puzzle?.forcedMoves || 1);
    }

    function expectedMove(puzzle, ply = 0) {
        return ply === 0 ? puzzle.move : puzzle.line[ply];
    }

    function isSolvedAt(puzzle, ply) {
        const needed = 2 * forcedCount(puzzle) - 1;
        return ply >= needed || ply >= puzzle.line.length;
    }

    // UTC makes the daily rollover independent of the player's time zone.
    function dailyPuzzle(puzzles, date = new Date()) {
        const day = Math.floor(date.getTime() / 86400000);
        return puzzles[((day % puzzles.length) + puzzles.length) % puzzles.length];
    }

    function restore(puzzle, Referee = Game) {
        const {board, position} = puzzle;
        const {bottom, top, barriers, goals, fixed, fences, turn, extra, left, humanFirst} = position;
        const map = {size: board.rows, width: board.cols, bottom, top, barriers, goals,
            fences: fixed, barrierFences: position.barrierFences};
        const game = new Referee(humanFirst, false, null, map);
        for (const [type, row, col] of fences) {
            if (type === "h") game.placeHorizontalWall(row, col);
            else game.placeVerticalWall(row, col);
        }
        game.board.pawns.forEach((pawn, i) => { pawn.numberOfLeftWalls = left[i]; });
        game.turn = turn;
        game.extraMoves = [...extra];
        return game;
    }

    const api = {sameMove, checkMove, hasFencesInHand, servedPuzzles, forcedCount, expectedMove, isSolvedAt, dailyPuzzle, restore};
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QTactics = api;
})(globalThis);
