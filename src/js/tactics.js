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

    // The bottom side (isHumanSide) moves up toward row 0; flip when the solver is the top side.
    function needsFlip(puzzle) {
        return (puzzle.position.turn % 2 === 0) !== !!puzzle.position.humanFirst;
    }

    function orient(puzzle) {
        if (!needsFlip(puzzle)) return {...puzzle, flipped: false};
        const {board, position} = puzzle;
        const lastRow = board.rows - 1, lastCol = board.cols - 1;
        const turnPos = ([r, c]) => [lastRow - r, lastCol - c];
        const turnFence = ([type, r, c]) => [type, lastRow - 1 - r, lastCol - 1 - c];
        const turnWall = pos => [lastRow - 1 - pos[0], lastCol - 1 - pos[1]];
        const turnMove = ([pawn, h, v]) => [pawn ? turnPos(pawn) : null, h ? turnWall(h) : null, v ? turnWall(v) : null];
        return {
            ...puzzle,
            flipped: true,
            move: turnMove(puzzle.move),
            line: puzzle.line.map(turnMove),
            ...(puzzle.refutes ? {refutes: puzzle.refutes.map(([wrong, reply]) => [turnMove(wrong), turnMove(reply)])} : {}),
            position: {
                ...position,
                bottom: turnPos(position.top),
                top: turnPos(position.bottom),
                goals: {bottom: position.goals.top.map(turnPos), top: position.goals.bottom.map(turnPos)},
                barriers: position.barriers.map(turnPos),
                fixed: position.fixed.map(turnFence),
                fences: position.fences.map(turnFence),
                humanFirst: !position.humanFirst
            }
        };
    }

    // Count the solver's moves so the step-through matches "Win in N".
    function stepText(puzzle, ply, notation) {
        const total = puzzle.winIn || Math.ceil(puzzle.line.length / 2);
        if (!ply) return `Move 0 of ${total}`;
        const other = puzzle.side === "White" ? "Black" : "White";
        const mover = ply % 2 ? puzzle.side : other;
        return `Move ${Math.ceil(ply / 2)} of ${total} · ${mover} ${notation(puzzle.line[ply - 1], puzzle.board.rows)}`;
    }

    function analysisRecord(puzzle, ply = 0) {
        const oriented = orient(puzzle);
        const count = Math.max(0, Math.min(oriented.line.length, ply));
        return {
            type: "tactics",
            humanFirst: oriented.position.humanFirst,
            puzzle: {board: oriented.board, position: oriented.position},
            moves: oriented.line.slice(0, count).map(move => ({move}))
        };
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

    const api = {analysisRecord, checkMove, dailyPuzzle, needsFlip, orient, restore, stepText};
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QTactics = api;
})(globalThis);
