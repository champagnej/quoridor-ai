"use strict";

class TacticsPage {
    constructor(view) {
        this.view = view;
        this.app = document.querySelector(".app");
        this.panel = document.getElementById("tactics_panel");
        this.confirmRow = document.querySelector(".confirm_row");
        this.playControls = this.confirmRow.parentElement;
        this.title = document.getElementById("tactics_title");
        this.goal = document.getElementById("tactics_goal");
        this.status = document.getElementById("tactics_status");
        this.detail = document.getElementById("tactics_detail");
        this.rating = document.getElementById("tactics_rating");
        this.daily = document.getElementById("tactics_daily");
        this.next = document.getElementById("tactics_next");
        this.retry = document.getElementById("tactics_retry");
        this.analyze = document.getElementById("tactics_analyze");
        this.line = document.getElementById("tactics_line");
        this.votes = document.getElementById("tactics_vote");
        this.voteButtons = [...this.votes.querySelectorAll("button")];
        for (const button of this.voteButtons) button.onclick = () => this.vote(button.value);
        this.back = document.getElementById("tactics_back");
        this.forward = document.getElementById("tactics_forward");
        this.step = document.getElementById("tactics_step");
        this.resultsBar = document.getElementById("tactics_results");
        this.summary = document.getElementById("tactics_summary");
        this.copy = document.getElementById("tactics_copy");
        this.copyStatus = document.getElementById("tactics_copy_status");
        this.daily.onclick = () => this.pickFresh(QTactics.dailyPuzzle(this.puzzles));
        // One main button: "Give up" until the puzzle is done, then "Next puzzle".
        this.next.onclick = () => {
            if (QTactics.isDone(this.progress, this.puzzle.id)) this.pickNext();
            // A double tap on "Next puzzle" must not give up the puzzle it brings.
            else if (Date.now() - this.pickedAt > 600) this.revealAnswer();
        };
        this.retry.onclick = () => this.retryPuzzle();
        this.analyze.onclick = () => this.openAnalysis();
        this.back.onclick = () => this.showPosition(this.ply - 1, this.result);
        this.forward.onclick = () => this.showPosition(this.ply + 1, this.result);
        this.copy.onclick = () => this.copyResults();
        this.attempt = null;
        this.copyTimer = null;
        this.replyTimer = null;
        this.lastCopyMessage = "";
        this.progress = QTactics.loadProgress(null);
        try {
            this.progress = QTactics.loadProgress(localStorage.getItem(QTactics.STORAGE_KEY));
        } catch (error) { /* storage unavailable */ }
        document.addEventListener("visibilitychange", () => {
            if (!this.attempt) return;
            if (document.hidden) this.attempt.clock.pause();
            else if (this.opened) this.attempt.clock.resume();
        });
        window.addEventListener("pagehide", () => this.abandonAttempt());
        window.addEventListener("hashchange", () => this.openLink());
        // The rest of the view is built after this page.
        setTimeout(() => this.openLink());
    }

    save() {
        try {
            // Keep attempts another tab or a save link added since this page loaded.
            const stored = QTactics.loadProgress(localStorage.getItem(QTactics.STORAGE_KEY));
            this.progress.attempts = QTactics.mergeAttempts(stored.attempts, this.progress.attempts);
            localStorage.setItem(QTactics.STORAGE_KEY, JSON.stringify(this.progress));
        }
        catch (error) { /* storage unavailable */ }
    }

    // The other device's tries arrived (recorder.js sync): the rating and totals follow.
    refresh() {
        const stored = QTactics.loadProgress(localStorage.getItem(QTactics.STORAGE_KEY));
        this.progress.attempts = QTactics.mergeAttempts(stored.attempts, this.progress.attempts);
        if (this.opened && this.puzzle && this.puzzles) this.renderResults();
    }

    startAttempt(puzzleId, usedHint = false) {
        this.attempt = {
            puzzle: puzzleId,
            wrongMoves: [],
            usedHint: !!usedHint,
            usedAnalyze: false,
            clock: QTactics.createClock()
        };
    }

    finishAttempt(solved, usedHint = false) {
        if (!this.attempt) return null;
        this.attempt.clock.pause();
        const record = QTactics.makeAttempt({
            puzzle: this.attempt.puzzle,
            solved,
            wrongMoves: this.attempt.wrongMoves,
            ms: this.attempt.clock.ms(),
            usedHint: this.attempt.usedHint || usedHint,
            usedAnalyze: this.attempt.usedAnalyze,
            app: typeof APP_VERSION !== "undefined" ? APP_VERSION : null
        });
        // An earlier try at this puzzle means this one is not a first try.
        if (this.progress.attempts.some(a => a.puzzle === record.puzzle)) record.firstTry = false;
        if (this.puzzle?.id === record.puzzle) record.pr = QTactics.puzzleRating(this.puzzle);
        QTactics.recordAttempt(this.progress, record);
        this.attempt = null;
        this.save();
        this.renderResults();
        this.view.controller?.recorder?.backupTactics();
        return record;
    }

    vote(value) {
        if (!QTactics.setVote(this.progress.attempts, this.puzzle.id, value)) return;
        this.save();
        this.renderVote();
        this.view.controller?.recorder?.backupTactics();
    }

    // Offered once the puzzle is solved or its answer seen. Never required.
    renderVote() {
        const id = this.puzzle.id;
        this.votes.hidden = !QTactics.isDone(this.progress, id) || !this.progress.attempts.some(a => a.puzzle === id);
        if (!this.votes.hidden && QTactics.markAsked(this.progress.attempts, id)) {
            this.save();
            this.view.controller?.recorder?.backupTactics();
        }
        const vote = QTactics.puzzleVote(this.progress.attempts, id);
        for (const button of this.voteButtons) button.setAttribute("aria-pressed", String(button.value === vote));
    }

    abandonAttempt() {
        if (!this.attempt) return;
        if (this.attempt.wrongMoves.length || this.attempt.usedAnalyze) this.finishAttempt(false, false);
        else {
            this.attempt.clock.pause();
            this.attempt = null;
        }
    }

    // A wrong move or Analyze already decides the first try, so show the drop before the attempt is saved.
    renderRating() {
        const open = this.attempt;
        const attempts = this.progress.attempts.slice();
        if (open && (open.wrongMoves.length || open.usedAnalyze)) attempts.push({puzzle: open.puzzle, firstTry: false,
            app: typeof APP_VERSION !== "undefined" ? APP_VERSION : null});
        const ratings = QTactics.replayRatings(attempts, this.puzzles);
        // Show the change only while this puzzle is the newest one to count.
        const change = ratings.last?.puzzle === this.puzzle.id ? ratings.last.change : 0;
        this.rating.textContent = "Rating " + ratings.player + (change ? ` (${change > 0 ? "+" : ""}${change})` : "");
        this.rating.hidden = false;
        const puzzle = this.puzzle;
        this.detail.textContent = [
            QTactics.forcedCount(puzzle) > 1 ? puzzle.tier : puzzle.winIn ? "Win in " + puzzle.winIn : null,
            "Puzzle ~" + ratings.puzzle(puzzle) + " est.",
            puzzle.board.map || `${puzzle.board.rows} × ${puzzle.board.cols}`].filter(Boolean).join(" · ");
    }

    renderResults() {
        this.renderRating();
        const text = QTactics.summaryText(this.progress.attempts);
        this.summary.textContent = text;
        this.resultsBar.hidden = !text;
    }

    async copyResults() {
        const payload = QTactics.exportResults(this.progress.attempts, typeof APP_VERSION !== "undefined" ? APP_VERSION : null);
        const text = JSON.stringify(payload, null, 1);
        let ok = false;
        try {
            if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
            await navigator.clipboard.writeText(text);
            ok = true;
        } catch (error) {
            ok = TacticsPage.legacyCopy(text);
        }
        this.reportCopy(ok);
    }

    static legacyCopy(text) {
        const previousFocus = document.activeElement;
        const field = Object.assign(document.createElement("textarea"), {value: text});
        field.setAttribute("readonly", "");
        field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
        document.body.append(field);
        field.select();
        try {
            return !!document.execCommand("copy");
        } catch (error) {
            return false;
        } finally {
            field.remove();
            previousFocus?.focus?.({preventScroll: true});
        }
    }

    reportCopy(ok) {
        clearTimeout(this.copyTimer);
        let message = ok ? "Copied" : "Copy failed";
        if (message === this.lastCopyMessage) message += "\u00A0";
        this.lastCopyMessage = message;
        this.copyStatus.dataset.state = ok ? "copied" : "failed";
        this.copyStatus.textContent = "";
        requestAnimationFrame(() => { this.copyStatus.textContent = message; });
        this.copyTimer = setTimeout(() => {
            delete this.copyStatus.dataset.state;
            this.copyStatus.textContent = "";
        }, 2000);
    }

    openLink() {
        const id = QTactics.linkedId(location.hash);
        if (!id) return;
        this.linked = id;
        if (this.opened) {
            // Still loading: open() reads this.linked itself.
            if (this.puzzles) this.showLinked(this.opened);
        } else document.querySelector('.rail [data-go="tactics"]').click();
    }

    async load(url) {
        // The player can open Tactics before the worker has taken control of the first page.
        const firstLoad = !navigator.serviceWorker?.controller && typeof caches !== "undefined";
        const response = await fetch(url);
        if (!response.ok) throw new Error("Puzzle data unavailable");
        const copy = firstLoad ? response.clone() : null;
        const puzzles = await response.json();
        if (Array.isArray(puzzles) && !puzzles.length) throw new Error("Puzzle set is empty");
        if (copy) caches.open("quoridor-ai-cache-v" + APP_VERSION).then(cache => cache.put(url, copy)).catch(() => {});
        return puzzles;
    }

    // Labs: calculation puzzles first, then the two proven hard sets, the earlier multi-move set, then the small-board search.
    // The middlegame set (puzzles-middle.json) is left out until it holds proven puzzles: its two were engine picks.
    async loadLabs() {
        const sets = await Promise.all(["calc", "hard", "small-hard", "multi", "small-search"].map(set => this.load(`data/puzzles-${set}.json`)));
        return sets.flat().map(p => p.labs ? {...p, ...p.labs} : p);
    }

    // Labs also spaces similar puzzles apart. Only open() asks for it, so a Labs link opened without Labs leaves the
    // order alone. Without the file the order is the plain one.
    async loadSpacing() {
        return QTactics.spacingFrom(await this.load("data/puzzle-spacing.json").catch(() => null));
    }

    // Everyone: the one-move set, the proven hard set, and the multi-move puzzles where both sides hold fences.
    // The multi-move puzzles where only the solver holds fences stay in Labs.
    async loadPublic() {
        const [basic, hard, multi] = await Promise.all(["puzzles", "puzzles-hard", "puzzles-multi"].map(name => this.load(`data/${name}.json`)));
        return [...basic, ...hard, ...multi.filter(p => p.position.left.every(n => n >= 1))];
    }

    // A link may name a puzzle from the other set (with or without labs).
    async showLinked(visit) {
        const id = this.linked;
        this.linked = null;
        let puzzle = this.puzzles.find(p => p.id === id);
        if (!puzzle) {
            // Labs shows the 11 public lines the fixed winner tie-break changed (night-bestline), stored under "labs".
            const other = this.view.labs ? this.loadPublic().then(set => set.map(p => p.labs ? {...p, ...p.labs} : p))
                : this.loadLabs();
            puzzle = (await other.catch(() => [])).find(p => p.id === id);
            if (this.opened !== visit) return;
        }
        // A link opens its puzzle unsolved. A reload names the puzzle already on, which stays as it was
        // unless it is done: a done puzzle would open on its answer with no move to make.
        if (puzzle) return id === this.progress.current && !QTactics.isDone(this.progress, id)
            ? this.pick(puzzle) : this.pickFresh(puzzle);
        View.printNote("That puzzle is not in this version.", "link_message_box");
        if (this.puzzle) this.setLink();
        else this.resumeSaved();
    }

    // The address bar always names the puzzle on screen, so copying it shares that puzzle.
    setLink() {
        const url = new URL(location.href);
        // A shared link must not turn Labs on for whoever opens it. Either set's puzzle opens without it.
        url.searchParams.delete("labs");
        history.replaceState(history.state, "", url.pathname + url.search + "#puzzle=" + this.puzzle.id);
    }

    // Leaving or reloading must not skip a puzzle whose answer is still unseen.
    resumeSaved() {
        const saved = this.puzzles.find(puzzle => puzzle.id === this.progress.current);
        if (saved && !QTactics.isDone(this.progress, saved.id)) this.pick(saved);
        else this.pickNext();
    }

    async open() {
        if (this.opened) return;
        const view = this.view;
        this.newGameWasOpen = !view.htmlNewGameBox.classList.contains("hidden");
        this.resultWasOpen = !view.htmlResultBox.classList.contains("hidden");
        view.controller.pauseForAnalysis();
        View.removePreviousFadeInoutBox();
        for (const box of [view.htmlAboutBox, view.htmlNewGameBox, view.htmlResultBox]) box.classList.add("hidden");
        this.app.classList.add("tactics");
        this.panel.hidden = false;
        const visit = this.opened = {};
        this.line.before(this.confirmRow);
        view.moveHandler = move => this.play(move);
        view.game = null;
        view.renderBoard();
        this.title.textContent = "Tactics";
        this.goal.textContent = "";
        this.goal.hidden = true;
        this.status.textContent = "Loading puzzles…";
        this.detail.textContent = "";
        for (const el of [this.rating, this.daily, this.next, this.retry, this.analyze, this.line, this.resultsBar]) el.hidden = true;
        try {
            if (!this.puzzles && view.labs) [this.puzzles, this.spacing] = await Promise.all([this.loadLabs(), this.loadSpacing()]);
            else if (!this.puzzles) this.puzzles = await this.loadPublic();
            if (this.opened !== visit) return;
            if (this.linked) await this.showLinked(visit);
            else this.resumeSaved();
        } catch (error) {
            if (this.opened === visit) this.status.textContent = "Puzzles could not load. Open Tactics again to retry.";
        }
    }

    leaveView() {
        clearTimeout(this.replyTimer);
        if (QTactics.linkedId(location.hash)) history.replaceState(history.state, "", location.pathname + location.search);
        this.opened = null;
        this.accepting = false;
        this.panel.hidden = true;
        this.playControls.insertBefore(this.confirmRow, this.playControls.querySelector(".main_row"));
        this.app.classList.remove("tactics");
        const view = this.view;
        view.moveHandler = null;
        view.livePawnUp(null);
        view.pickPawn(false);
        view.skipClick = false;
    }

    close() {
        this.abandonAttempt();
        this.leaveView();
        const view = this.view;
        view.game = view.controller.game;
        if (view.game) view.render();
        else view.renderBoard();
        if (!view.game || this.newGameWasOpen) view.showNewGameBox();
        else if (this.resultWasOpen) view.htmlResultBox.classList.remove("hidden");
        view.controller.resumeAfterAnalysis();
    }

    openAnalysis() {
        if (!this.oriented || !this.view.analysis) return;
        if (this.attempt) {
            this.attempt.usedAnalyze = true;
            this.attempt.clock.pause();
        }
        // Leaving while the reply is on its way comes back with the reply played.
        const replying = this.result === "replying";
        const puzzle = this.puzzle, ply = this.ply + (replying ? 1 : 0), result = replying ? "ready" : this.result,
            wrongMove = this.wrongMove, attempt = this.attempt;
        const newGameWasOpen = this.newGameWasOpen, resultWasOpen = this.resultWasOpen;
        const record = QTactics.analysisRecord(this.oriented, this.oriented.line.length);
        this.leaveView();
        this.view.analysis.open(record, this.analyze, {
            ply,
            backLabel: "Back to puzzle",
            newGameWasOpen,
            resultWasOpen,
            onReturn: () => this.resume(puzzle, ply, result, wrongMove, attempt, newGameWasOpen, resultWasOpen)
        });
    }

    resume(puzzle, ply, result, wrongMove, attempt, newGameWasOpen, resultWasOpen) {
        this.opened = {};
        this.newGameWasOpen = newGameWasOpen;
        this.resultWasOpen = resultWasOpen;
        this.puzzle = puzzle;
        this.oriented = QTactics.orient(puzzle);
        this.wrongMove = wrongMove;
        this.attempt = attempt;
        this.attempt?.clock.resume();
        const view = this.view;
        view.controller.pauseForAnalysis();
        View.removePreviousFadeInoutBox();
        for (const box of [view.htmlAboutBox, view.htmlNewGameBox, view.htmlResultBox]) box.classList.add("hidden");
        this.app.classList.add("tactics");
        this.panel.hidden = false;
        this.line.before(this.confirmRow);
        view.moveHandler = move => this.play(move);
        this.setLink();
        this.showPosition(ply, result);
        // A link followed from Analysis opens once the puzzle is back.
        if (this.linked) this.showLinked(this.opened);
    }

    pick(puzzle) {
        this.abandonAttempt();
        this.puzzle = puzzle;
        this.oriented = QTactics.orient(puzzle);
        this.wrongMove = null;
        this.revealedFrom = 0;
        this.pickedAt = Date.now();
        // Only a link leaves an unfinished puzzle, and Next comes back to it.
        const left = this.progress.current;
        const unfinished = id => this.puzzles.some(p => p.id === id) && !QTactics.isDone(this.progress, id);
        if (left && left !== puzzle.id && unfinished(left) && !unfinished(this.progress.owed))
            this.progress.owed = left;
        if (this.progress.owed === puzzle.id) delete this.progress.owed;
        this.progress.current = puzzle.id;
        this.progress.daily = puzzle === QTactics.dailyPuzzle(this.puzzles);
        this.save();
        this.setLink();
        const saved = this.progress.results[puzzle.id] ?? "ready";
        const state = saved === "seen" ? "revealed" : saved;
        if (state === "ready") this.startAttempt(puzzle.id, false);
        else this.attempt = null;
        this.showPosition(0, state);
    }

    retryPuzzle() {
        if (this.result === "revealed" || !this.attempt) {
            this.startAttempt(this.puzzle.id, this.result === "revealed");
        }
        this.showPosition(0, "ready");
    }

    revealAnswer() {
        if (this.attempt) this.finishAttempt(false, true);
        this.revealedFrom = this.ply;
        this.showAnswer("revealed", this.ply + 1);
    }

    pickNext() {
        this.abandonAttempt();
        const current = this.puzzle?.id ?? this.progress.current;
        const owed = this.puzzles.find(p => p.id === this.progress.owed && p.id !== current &&
            !QTactics.isDone(this.progress, p.id));
        const next = owed ?? QTactics.pickPuzzle(this.puzzles, this.progress, current, Math.random, this.spacing);
        this.pickFresh(next);
    }

    // A puzzle the player asks for starts unsolved. A kept result would open it on its answer with no move to make
    // (1.0.19-1.0.21 did this to every puzzle once the 10-puzzle Labs set was used up). The tries log is untouched.
    pickFresh(puzzle) {
        delete this.progress.results[puzzle.id];
        this.pick(puzzle);
    }

    play(move) {
        if (!this.accepting) return;
        const result = QTactics.checkMove(this.view.game, move, this.oriented.line[this.ply]);
        if (result === "correct") {
            if (!this.attempt) this.startAttempt(this.puzzle.id, false);
            const next = this.ply + 1;
            if (QTactics.isSolvedAt(this.oriented, next)) {
                this.finishAttempt(true, false);
                this.showAnswer("solved", next);
            } else {
                this.showPosition(next, "replying");
                this.replyTimer = setTimeout(() => this.showPosition(next + 1, "ready"), 450);
            }
        } else if (result === "wrong") {
            if (!this.attempt) this.startAttempt(this.puzzle.id, false);
            this.attempt.wrongMoves.push(QAnalysis.notation(move, this.view.game.size));
            this.wrongMove = move;
            this.showPosition(this.ply, "wrong");
        }
    }

    showAnswer(result, ply = 1) {
        this.progress.results[this.puzzle.id] = result;
        this.save();
        this.showPosition(ply, result);
    }

    showPosition(ply, result) {
        clearTimeout(this.replyTimer);
        this.ply = ply;
        this.result = result;
        // A wrong move leaves the board open, so the next try needs no button.
        this.accepting = result === "ready" || result === "wrong";
        const puzzle = this.oriented;
        const game = QTactics.restore(puzzle);
        for (const move of puzzle.line.slice(0, ply)) game.doMove(move);
        const view = this.view;
        view.game = game;
        view.renderBoard();
        view.pickPawn(false);
        // renderPlayers puts pawn 0 on top unless it is the human side.
        const top = game.board.pawns[0].isHumanSide ? 1 : 0;
        for (const [i, color] of ["White", "Black"].entries()) {
            const name = view.playerStrips[i === top ? 0 : 1].querySelector(".player_name");
            name.textContent = color;
            name.title = "";
            name.classList.add("shared");
        }
        if (this.accepting) {
            view._renderValidNextPawnPositions();
            view._renderValidNextWalls();
        }
        if (result === "revealed" && ply >= QTactics.seenPly(puzzle, this.revealedFrom) && !QTactics.isDone(this.progress, this.puzzle.id)) {
            this.progress.results[this.puzzle.id] = "seen";
            this.save();
        }
        const done = QTactics.isDone(this.progress, this.puzzle.id);
        const isDaily = this.puzzle === QTactics.dailyPuzzle(this.puzzles);
        const showLine = result === "solved" || result === "revealed";
        const name = move => QAnalysis.notation(move, game.size);
        // Round 2 puzzles store the refutation of the moves a quick look likes (harness/prove-puzzles.js). A
        // multi-move puzzle where the defender holds a fence stores the tempting move its fence punishes (trap).
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const trap = puzzle.trap && ply === 2 * (puzzle.trap.turn - 1) && same(puzzle.trap.move, this.wrongMove) &&
            [puzzle.trap.move, puzzle.trap.reply];
        const refuted = result === "wrong" && this.wrongMove &&
            (trap || !ply && puzzle.refutes?.find(([move]) => same(move, this.wrongMove)));
        this.title.textContent = isDaily ? "Daily puzzle" : "Tactics";
        // On some maps the goal is a set of squares, not the far row.
        const squares = QTactics.restore(puzzle).pawnOfTurn.goals;
        this.goal.textContent = puzzle.side + " to move, reach " + (squares ? "your goal squares" : "the top");
        this.goal.hidden = false;
        const moves = QTactics.forcedCount(puzzle);
        // Middlegame answers come from deep search, not proof, so the words say so.
        const engine = puzzle.engine && {
            ready: ply ? `Good. Find move ${ply / 2 + 1} of ${moves}.` : `Find the engine's best ${moves} moves.`,
            replying: "Good.",
            wrong: result !== "wrong" ? "" : name(this.wrongMove) + " is not the engine's choice. Try again.",
            solved: "Correct. That's the engine's best line.",
            revealed: "The engine's best line."
        };
        this.status.textContent = (engine || {
            ready: moves === 1 ? "Find the only winning move."
                : ply ? `Good. Find move ${ply / 2 + 1} of ${moves}.` : `Find all ${moves} winning moves.`,
            replying: "Good.",
            // Naming the move shows that each new try registered.
            wrong: result !== "wrong" ? "" : (refuted ? name(refuted[0]) + " looks right, but it loses to " + name(refuted[1]) + "."
                : name(this.wrongMove) + (moves === 1 ? " loses." : " lets the win slip.")) + " Try again.",
            solved: "Correct. Follow the winning line.",
            revealed: "Follow the winning line."
        })[result];
        this.daily.hidden = isDaily || !done;
        this.next.hidden = false;
        this.next.textContent = done ? "Next puzzle" : "Give up";
        // While the answer is being walked through, or a reply is on its way, there is nothing to tap.
        this.next.disabled = !done && (result === "revealed" || result === "replying");
        this.retry.hidden = result !== "revealed";
        // No engine help until the puzzle is solved or given up.
        this.analyze.hidden = !done && result !== "revealed";
        this.line.hidden = !showLine;
        this.back.disabled = ply === 0;
        this.forward.disabled = ply === puzzle.line.length;
        this.step.textContent = QTactics.stepText(puzzle, ply, QAnalysis.notation);
        this.renderVote();
        this.renderResults();
    }
}
