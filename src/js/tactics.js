"use strict";

(function (root) {
    function checkMove(game, move, answer) {
        if (game.winner !== null || (!move[0] && game.pawnOfTurn.numberOfLeftWalls <= 0) ||
            !game.isPossibleNextMove(move)) return "illegal";
        return move.every((cell, i) => cell === null ? answer[i] === null :
            answer[i] !== null && cell[0] === answer[i][0] && cell[1] === answer[i][1]) ? "correct" : "wrong";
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

    const api = {checkMove, dailyPuzzle, restore};
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QTactics = api;
})(globalThis);
