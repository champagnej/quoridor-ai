"use strict";

(function (root) {
    function checkMove(game, move, answer) {
        if (game.winner !== null || (!move[0] && game.pawnOfTurn.numberOfLeftWalls <= 0) ||
            !game.isPossibleNextMove(move)) return "illegal";
        return move.every((cell, i) => cell === null ? answer[i] === null :
            answer[i] !== null && cell[0] === answer[i][0] && cell[1] === answer[i][1]) ? "correct" : "wrong";
    }

    // A multi-move puzzle asks for forcedMoves solver moves; line holds them with the replies in between.
    function forcedCount(puzzle) {
        return puzzle.forcedMoves || 1;
    }

    function isSolvedAt(puzzle, ply) {
        return ply >= 2 * forcedCount(puzzle) - 1;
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
            ...(puzzle.trap ? {trap: {...puzzle.trap, move: turnMove(puzzle.trap.move), reply: turnMove(puzzle.trap.reply)}} : {}),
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
        // The shown line, which can be shorter than winIn: a lost side no longer stalls by walking backwards.
        const total = Math.ceil(puzzle.line.length / 2);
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
                ...saved,
                current: typeof saved.current === "string" ? saved.current : null,
                daily: !!saved.daily,
                results: saved.results && typeof saved.results === "object" ? {...saved.results} : {},
                attempts: Array.isArray(saved.attempts) ? saved.attempts.filter(Boolean) : []
            };
        } catch (error) {
            return empty;
        }
    }

    // Counts only visible time: the page pauses and resumes it on visibilitychange.
    function createClock(options = {}) {
        const now = options.now || (() => typeof performance !== "undefined" ? performance.now() : Date.now());
        const hidden = options.hidden || (() => typeof document !== "undefined" && !!document.hidden);
        let elapsed = 0;
        let startedAt = null;
        const clock = {
            start() {
                if (startedAt === null && !hidden()) startedAt = now();
            },
            pause() {
                if (startedAt === null) return;
                elapsed += now() - startedAt;
                startedAt = null;
            },
            resume() {
                clock.start();
            },
            ms() {
                const live = startedAt !== null ? now() - startedAt : 0;
                return Math.max(0, Math.round(elapsed + live));
            }
        };
        clock.start();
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
        const out = [], seen = new Map();
        for (const a of [...existing, ...incoming]) {
            if (!a || typeof a.puzzle !== "string" || typeof a.time !== "string") continue;
            const key = attemptKey(a);
            if (seen.has(key)) {
                // Two copies of one try differ only by the vote fields: the newest vote and the first showing win.
                const i = seen.get(key);
                if (String(a.voteAt || "") > String(out[i].voteAt || "")) out[i] = {...out[i], vote: a.vote, voteAt: a.voteAt};
                if (a.asked && !(out[i].asked <= a.asked)) out[i] = {...out[i], asked: a.asked};
                continue;
            }
            seen.set(key, out.length);
            out.push(a);
        }
        return out.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    }

    // A good/bad vote on a puzzle is stored on one of its tries, so the tries backup carries it. The newest tap wins
    // across retries, tabs and devices, and null is a vote taken back.
    function puzzleVote(attempts, id) {
        let newest = null;
        for (const a of attempts) if (a?.puzzle === id && a.voteAt && !(newest?.voteAt > a.voteAt)) newest = a;
        return newest?.vote ?? null;
    }

    const lastTry = (attempts, id) => attempts.reduce((last, a) =>
        a?.puzzle === id && (!last || String(a.time) >= String(last.time)) ? a : last, null);

    // `asked` marks that the vote buttons were shown, so "saw them, no tap" differs from "never saw them".
    // Returns true the first time.
    function markAsked(attempts, id, now = new Date()) {
        const last = lastTry(attempts, id);
        if (!last || attempts.some(a => a?.puzzle === id && a.asked)) return false;
        last.asked = now.toISOString();
        return true;
    }

    // Tapping the current vote again takes it back. A puzzle with no logged try has nowhere to keep a vote.
    function setVote(attempts, id, vote, now = new Date()) {
        const last = lastTry(attempts, id);
        if (!last) return false;
        markAsked(attempts, id, now);
        last.vote = puzzleVote(attempts, id) === vote ? null : vote;
        last.voteAt = now.toISOString();
        return true;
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

    // Where a puzzle's rating starts: the data's own `rating`, else an estimate from the win length and how hidden
    // the key move is. The estimate is not measured from players.
    function puzzleRating(puzzle) {
        if (puzzle.rating) return puzzle.rating;
        // A multi-move puzzle is as long as the moves it asks for, not the walk to the goal after them.
        const winIn = puzzle.forcedMoves || puzzle.winIn || Math.ceil((puzzle.line?.length || 5) / 2);
        return Math.min(2400, 700 + 100 * winIn + 200 * ((puzzle.difficulty || 1) - 1));
    }

    // Through 1.0.19 the board did not make clear which side was the solver's, so a miss from then says nothing about
    // the puzzle.
    const unfairMiss = a => !a.firstTry && !!a.app && a.app.localeCompare("1.0.19", undefined, {numeric: true}) <= 0;

    // Elo replayed from the attempt log, oldest first, whatever order tabs or devices stored it in. Only the first
    // try at each puzzle counts, and the puzzle moves by the exact opposite of the player (except an `unfairMiss`, which
    // moves only the player). An attempt keeps the
    // starting rating it was played against (`pr`), so a changed or removed puzzle leaves the player's history alone.
    // A removed puzzle with no `pr` counts as 1200. An attempt with no time (one still open) is the newest.
    function replayRatings(attempts = [], puzzles = []) {
        const starts = new Map(puzzles.map(p => [p.id, puzzleRating(p)]));
        const time = a => a.time || "9999";
        const changes = new Map(), puzzleChanges = new Map();
        let player = 1200, last = null;
        for (const a of attempts.filter(Boolean).sort((a, b) => time(a).localeCompare(time(b)))) {
            if (changes.has(a.puzzle)) continue;
            const against = a.pr || starts.get(a.puzzle) || 1200;
            const change = Math.round(32 * ((a.firstTry ? 1 : 0) - 1 / (1 + 10 ** ((against - player) / 400))));
            player += change;
            changes.set(a.puzzle, change);
            if (!unfairMiss(a)) puzzleChanges.set(a.puzzle, -change);
            last = {puzzle: a.puzzle, change};
        }
        return {player, last, puzzle: p => puzzleRating(p) + (puzzleChanges.get(p.id) || 0)};
    }

    // Puzzle links, #puzzle=<id>. The id names the source game and move (src/data/puzzles*.json), not a place in a list.
    function linkedId(hash) {
        const match = /^#puzzle=([^&]+)$/.exec(hash || "");
        try { return match ? decodeURIComponent(match[1]) : null; } catch (error) { return null; }
    }

    function isTried(progress, id) {
        return !!progress.results[id] || progress.attempts.some(a => a.puzzle === id);
    }

    // The ply to reach in a shown answer before moving on: two of the solver's winning moves, from the missed one.
    function seenPly(puzzle, from = 0) {
        return Math.min(from + 3, puzzle.line.length);
    }

    // The player may move on once they solved the puzzle or stepped that far into the answer ("seen").
    function isDone(progress, id) {
        return progress.results[id] === "solved" || progress.results[id] === "seen";
    }

    // Labs spacing (data/puzzle-spacing.json, built by harness/build-spacing.js): keep similar puzzles apart.
    // `recent` is how many of the latest served puzzles a new pick must not resemble. `band` is how much further from
    // the player's rating than the closest untried puzzle a pick may stray to make room for that.
    const SPACING = {recent: 8, band: 100};

    // The side file lists each similar pair once, as two positions in `ids`. Returns id -> ids of the puzzles like it.
    function spacingFrom(data, recent = SPACING.recent) {
        if (!data || !Array.isArray(data.ids) || !Array.isArray(data.pairs)) return null;
        const near = new Map();
        const link = (a, b) => near.has(a) ? near.get(a).add(b) : near.set(a, new Set([b]));
        for (let i = 0; i + 1 < data.pairs.length; i += 2) {
            const a = data.ids[data.pairs[i]], b = data.ids[data.pairs[i + 1]];
            if (a !== undefined && b !== undefined) { link(a, b); link(b, a); }
        }
        return {near, recent};
    }

    // The puzzles the player saw last, newest first: the one on screen, then the logged tries.
    function recentServed(progress, current, count) {
        const out = current ? [current] : [];
        const newest = [...progress.attempts].filter(Boolean).sort((a, b) => String(b.time).localeCompare(String(a.time)));
        for (const a of newest) {
            if (out.length >= count) break;
            if (!out.includes(a.puzzle)) out.push(a.puzzle);
        }
        return out.slice(0, count);
    }

    // Tries the full spacing first, then forgets the oldest served puzzle one at a time. With none left to forget
    // every candidate stays, so a pick is never refused. `choose` gets the candidates that passed.
    function spaced(candidates, recent, spacing, choose) {
        for (let n = Math.min(spacing.recent, recent.length); n > 0; n--) {
            const last = recent.slice(0, n);
            const fine = candidates.filter(p => !last.some(id => spacing.near.get(p.id)?.has(id)));
            if (fine.length) return choose(fine);
        }
        return choose(candidates);
    }

    // The next puzzle at the player's level: untried and closest to their rating, at random among near ties. With all
    // tried, it takes the ten closest, misses first, then the longest unseen. `spacing` (Labs only, from spacingFrom)
    // also skips untried puzzles like one of the last few served: it looks at every untried puzzle within the band, and
    // relaxes step by step to the plain pick above when nothing is left. Once all are tried it stays out: among only ten
    // puzzles it served the same few over and over (Neon's review, 2026-12-12), and misses are meant to come back.
    function pickPuzzle(puzzles, progress, current = null, random = Math.random, spacing = null) {
        const ratings = replayRatings(progress.attempts, puzzles);
        const gap = p => Math.abs(ratings.puzzle(p) - ratings.player);
        const others = puzzles.filter(p => p.id !== current);
        const untried = others.filter(p => !isTried(progress, p.id));
        const recent = untried.length && spacing?.near.size ? recentServed(progress, current, spacing.recent) : [];
        const around = list => {
            const best = Math.min(...list.map(gap));
            const near = list.filter(p => gap(p) <= best + 25);
            return near[Math.floor(random() * near.length)];
        };
        if (untried.length) {
            if (!recent.length) return around(untried);
            const reach = Math.min(...untried.map(gap)) + (spacing.band ?? SPACING.band);
            return spaced(untried.filter(p => gap(p) <= reach), recent, spacing, around);
        }
        const seen = p => {
            const last = progress.attempts.filter(a => a.puzzle === p.id)
                .reduce((x, a) => !x || String(a.time) > String(x.time) ? a : x, null);
            // A retry is never a "first try", so a miss is judged on the latest try itself.
            const missed = !!last && (!last.solved || !!last.wrongMoves?.length || !!last.usedHint || !!last.usedAnalyze);
            return {missed, time: String(last?.time || "")};
        };
        return others.sort((a, b) => gap(a) - gap(b)).slice(0, 10).map(p => ({p, ...seen(p)}))
            .sort((a, b) => b.missed - a.missed || a.time.localeCompare(b.time))[0]?.p ?? puzzles[0];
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
    // The id carries the device, so two devices on one save link never overwrite each other's copy.
    function backupRecords(attempts = [], {guest, device, player, app = null, seq = Date.now(), maxBytes = 240000} = {}) {
        if (!attempts.length) return [];
        const make = (chunkIndex, slice) => ({
            id: ["tactics-backup", device, chunkIndex ? chunkIndex + 1 : null].filter(Boolean).join("-"),
            kind: "tactics",
            seq,
            app: app || null,
            moves: [],
            guest,
            ...(player ? {player} : {}),
            attempts: slice
        });
        const records = [];
        const empty = JSON.stringify(make(999, [])).length;
        let slice = [], size = empty;
        for (const attempt of attempts) {
            const added = JSON.stringify(attempt).length + 1;
            if (slice.length && size + added > maxBytes) {
                records.push(make(records.length, slice));
                slice = [];
                size = empty;
            }
            slice.push(attempt);
            size += added;
        }
        records.push(make(records.length, slice));
        return records;
    }

    const api = {
        forcedCount, isSolvedAt,
        STORAGE_KEY,
        analysisRecord,
        backupRecords,
        checkMove,
        createClock,
        dailyPuzzle,
        exportResults,
        formatDuration,
        isDone,
        isTried,
        linkedId,
        loadProgress,
        makeAttempt,
        mergeAttempts,
        needsFlip,
        orient,
        pickPuzzle,
        spacingFrom, recentServed, SPACING,
        puzzleRating,
        recordAttempt, puzzleVote, markAsked, setVote,
        replayRatings,
        seenPly,
        restore,
        stepText,
        summarizeAttempts,
        summaryText
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.QTactics = api;
})(globalThis);
