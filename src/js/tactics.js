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

    const STORAGE_KEY = "quoridorTactics";

    function loadProgress(raw) {
        const empty = {current: null, daily: false, results: {}, attempts: []};
        if (!raw) return empty;
        try {
            const saved = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (!saved || typeof saved !== "object") return empty;
            return {
                current: typeof saved.current === "string" ? saved.current : null,
                daily: !!saved.daily,
                results: saved.results && typeof saved.results === "object" ? {...saved.results} : {},
                attempts: Array.isArray(saved.attempts) ? saved.attempts.filter(Boolean) : []
            };
        } catch (error) {
            return empty;
        }
    }

    // Foreground time inside [from, to], using PerformanceTimeline visibility-state entries when available.
    function visibleSpanMs(from, to, entries) {
        if (!(to > from)) return 0;
        if (!entries || !entries.length) return to - from;
        let total = 0;
        for (let i = 0; i < entries.length; i++) {
            if (entries[i].name !== "visible") continue;
            const start = Math.max(from, entries[i].startTime);
            const end = Math.min(to, i + 1 < entries.length ? entries[i + 1].startTime : to);
            if (end > start) total += end - start;
        }
        return total;
    }

    function createClock(options = {}) {
        const now = options.now || (() => typeof performance !== "undefined" ? performance.now() : Date.now());
        const hidden = options.hidden || (() => typeof document !== "undefined" && !!document.hidden);
        const entries = options.entries || (() => typeof performance !== "undefined" &&
            typeof performance.getEntriesByType === "function" ? performance.getEntriesByType("visibility-state") : []);
        let elapsed = 0;
        let startedAt = null;
        const clock = {
            start() {
                if (startedAt === null && !hidden()) startedAt = now();
            },
            pause() {
                if (startedAt === null) return;
                elapsed += visibleSpanMs(startedAt, now(), entries());
                startedAt = null;
            },
            resume() {
                if (startedAt === null && !hidden()) startedAt = now();
            },
            ms() {
                const live = startedAt !== null ? visibleSpanMs(startedAt, now(), entries()) : 0;
                return Math.max(0, Math.round(elapsed + live));
            }
        };
        if (options.autoStart !== false) clock.start();
        return clock;
    }

    function makeAttempt({puzzle, solved, wrongMoves = [], ms = 0, usedHint = false, usedAnalyze = false, app = null, time = null}) {
        const wrong = Array.isArray(wrongMoves) ? wrongMoves.map(String) : [];
        const ok = !!solved;
        const hint = !!usedHint;
        const analyze = !!usedAnalyze;
        return {
            puzzle: String(puzzle),
            solved: ok,
            firstTry: ok && wrong.length === 0 && !hint && !analyze,
            wrongMoves: wrong,
            ms: Math.max(0, Math.round(Number(ms) || 0)),
            usedHint: hint,
            usedAnalyze: analyze,
            app: app ? String(app) : null,
            time: time || new Date().toISOString()
        };
    }

    // Attempts are append-only: never delete a player's history.
    function recordAttempt(progress, attempt) {
        if (!Array.isArray(progress.attempts)) progress.attempts = [];
        progress.attempts.push(attempt);
        return attempt;
    }

    function attemptKey(a) {
        return `${a.puzzle}|${a.time}|${a.ms}|${a.solved ? 1 : 0}|${a.firstTry ? 1 : 0}`;
    }

    function mergeAttempts(existing = [], incoming = []) {
        const out = [], seen = new Set();
        for (const a of [...existing, ...incoming]) {
            if (!a || typeof a.puzzle !== "string" || typeof a.time !== "string") continue;
            const key = attemptKey(a);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(a);
        }
        return out.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    }

    function summarizeAttempts(attempts = []) {
        let solved = 0, missed = 0, solveMs = 0, solveCount = 0;
        for (const a of attempts) {
            if (!a) continue;
            if (a.firstTry) solved++;
            else missed++;
            if (a.solved && typeof a.ms === "number" && a.ms >= 0) {
                solveMs += a.ms;
                solveCount++;
            }
        }
        return {
            total: solved + missed,
            solved,
            missed,
            avgMs: solveCount ? Math.round(solveMs / solveCount) : null
        };
    }

    function formatDuration(ms) {
        if (!(ms >= 0)) return "";
        if (ms < 1000) return "<1s";
        const sec = Math.round(ms / 1000);
        if (sec < 60) return `${sec}s`;
        const min = Math.floor(sec / 60), rem = sec % 60;
        return rem ? `${min}m ${rem}s` : `${min}m`;
    }

    function summaryText(attempts = []) {
        const {total, solved, missed, avgMs} = summarizeAttempts(attempts);
        if (!total) return "";
        const parts = [`${solved} solved`, `${missed} missed`];
        if (avgMs !== null) parts.push(`avg ${formatDuration(avgMs)}`);
        return parts.join(" · ");
    }

    function exportResults(attempts = [], app = null, now = new Date()) {
        return {
            exported: now.toISOString(),
            app: app || null,
            summary: summarizeAttempts(attempts),
            attempts: attempts.slice()
        };
    }

    // Pack attempts into POST /api/games records under the 300 KB server limit without dropping old attempts.
    function backupRecords(attempts = [], {guest, player, app = null, seq = Date.now(), maxBytes = 240000} = {}) {
        if (!attempts.length) return [];
        const make = (chunkIndex, slice) => ({
            id: chunkIndex === 0 ? "tactics-backup" : `tactics-backup-${chunkIndex + 1}`,
            kind: "tactics",
            seq,
            app: app || null,
            moves: [],
            guest,
            ...(player ? {player} : {}),
            attempts: slice
        });
        const records = [];
        let slice = [];
        for (const attempt of attempts) {
            const candidate = [...slice, attempt];
            if (slice.length && JSON.stringify(make(records.length, candidate)).length > maxBytes) {
                records.push(make(records.length, slice));
                slice = [attempt];
            } else {
                slice = candidate;
            }
        }
        if (slice.length) records.push(make(records.length, slice));
        return records;
    }

    const api = {
        STORAGE_KEY,
        analysisRecord,
        backupRecords,
        checkMove,
        createClock,
        dailyPuzzle,
        exportResults,
        formatDuration,
        loadProgress,
        makeAttempt,
        mergeAttempts,
        needsFlip,
        orient,
        recordAttempt,
        restore,
        stepText,
        summarizeAttempts,
        summaryText,
        visibleSpanMs
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QTactics = api;
})(globalThis);
