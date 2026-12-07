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
        this.daily = document.getElementById("tactics_daily");
        this.next = document.getElementById("tactics_next");
        this.retry = document.getElementById("tactics_retry");
        this.answer = document.getElementById("tactics_answer");
        this.analyze = document.getElementById("tactics_analyze");
        this.line = document.getElementById("tactics_line");
        this.back = document.getElementById("tactics_back");
        this.forward = document.getElementById("tactics_forward");
        this.step = document.getElementById("tactics_step");
        this.daily.onclick = () => this.pick(QTactics.dailyPuzzle(this.puzzles));
        this.next.onclick = () => this.pickNext();
        this.retry.onclick = () => this.showPosition(0, "ready");
        this.answer.onclick = () => this.showAnswer("revealed");
        this.analyze.onclick = () => this.openAnalysis();
        this.back.onclick = () => this.showPosition(this.ply - 1, this.result);
        this.forward.onclick = () => this.showPosition(this.ply + 1, this.result);
        this.progress = {current: null, results: {}};
        try {
            const saved = JSON.parse(localStorage.getItem("quoridorTactics"));
            if (saved?.results) this.progress = saved;
        } catch (error) { /* storage unavailable */ }
    }

    save() {
        try { localStorage.setItem("quoridorTactics", JSON.stringify(this.progress)); }
        catch (error) { /* storage unavailable */ }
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
        this.line.before(this.confirmRow);
        view.moveHandler = move => this.play(move);
        view.game = null;
        view.renderBoard();
        this.title.textContent = "Tactics";
        this.goal.textContent = "";
        this.goal.hidden = true;
        this.status.textContent = "Loading puzzles…";
        this.detail.textContent = "";
        for (const el of [this.daily, this.next, this.retry, this.answer, this.analyze, this.line]) el.hidden = true;
        const visit = this.opened = {};
        try {
            if (!this.puzzles) {
                const url = "data/puzzles.json";
                // The player can open Tactics before the worker has taken control of the first page.
                const firstLoad = !navigator.serviceWorker?.controller && typeof caches !== "undefined";
                const response = await fetch(url);
                if (!response.ok) throw new Error("Puzzle data unavailable");
                const copy = firstLoad ? response.clone() : null;
                const puzzles = await response.json();
                if (!puzzles.length) throw new Error("Puzzle set is empty");
                this.puzzles = puzzles;
                if (copy) caches.open("quoridor-ai-cache-v" + APP_VERSION)
                    .then(cache => cache.put(url, copy)).catch(() => {});
            }
            if (this.opened !== visit) return;
            const daily = QTactics.dailyPuzzle(this.puzzles);
            const saved = this.puzzles.find(puzzle => puzzle.id === this.progress.current);
            this.pick(this.progress.daily ? daily : saved ?? daily);
        } catch (error) {
            if (this.opened === visit) this.status.textContent = "Puzzles could not load. Open Tactics again to retry.";
        }
    }

    leaveView() {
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
        const puzzle = this.puzzle, ply = this.ply, result = this.result, wrongMove = this.wrongMove;
        const newGameWasOpen = this.newGameWasOpen, resultWasOpen = this.resultWasOpen;
        const record = QTactics.analysisRecord(this.oriented, ply);
        this.leaveView();
        this.view.analysis.open(record, this.analyze, {
            ply,
            backLabel: "Back to tactics",
            newGameWasOpen,
            resultWasOpen,
            onReturn: () => this.resume(puzzle, ply, result, wrongMove, newGameWasOpen, resultWasOpen)
        });
    }

    resume(puzzle, ply, result, wrongMove, newGameWasOpen, resultWasOpen) {
        this.opened = {};
        this.newGameWasOpen = newGameWasOpen;
        this.resultWasOpen = resultWasOpen;
        this.puzzle = puzzle;
        this.oriented = QTactics.orient(puzzle);
        this.wrongMove = wrongMove;
        const view = this.view;
        view.controller.pauseForAnalysis();
        View.removePreviousFadeInoutBox();
        for (const box of [view.htmlAboutBox, view.htmlNewGameBox, view.htmlResultBox]) box.classList.add("hidden");
        this.app.classList.add("tactics");
        this.panel.hidden = false;
        view.moveHandler = move => this.play(move);
        this.showPosition(ply, result);
    }

    pick(puzzle) {
        this.puzzle = puzzle;
        this.oriented = QTactics.orient(puzzle);
        this.wrongMove = null;
        this.progress.current = puzzle.id;
        this.progress.daily = puzzle === QTactics.dailyPuzzle(this.puzzles);
        this.save();
        const state = this.progress.results[puzzle.id] ?? "ready";
        this.showPosition(0, state);
    }

    pickNext() {
        const start = this.puzzles.indexOf(this.puzzle);
        const next = this.puzzles.slice(start + 1).concat(this.puzzles.slice(0, start));
        this.pick(next.find(puzzle => !this.progress.results[puzzle.id]) ?? next[0] ?? this.puzzle);
    }

    play(move) {
        if (!this.accepting) return;
        const result = QTactics.checkMove(this.view.game, move, this.oriented.move);
        if (result === "correct") this.showAnswer("solved");
        else if (result === "wrong") {
            this.wrongMove = move;
            this.showPosition(0, "wrong");
        }
    }

    showAnswer(result) {
        this.progress.results[this.puzzle.id] = result;
        this.save();
        this.showPosition(1, result);
    }

    showPosition(ply, result) {
        this.ply = ply;
        this.result = result;
        this.accepting = result === "ready";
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
        const isDaily = this.puzzle === QTactics.dailyPuzzle(this.puzzles);
        const showLine = result === "solved" || result === "revealed";
        const name = move => QAnalysis.notation(move, game.size);
        // Round 2 puzzles store the refutation of the moves a quick look likes (harness/prove-puzzles.js).
        const refuted = result === "wrong" && this.wrongMove &&
            puzzle.refutes?.find(([move]) => JSON.stringify(move) === JSON.stringify(this.wrongMove));
        this.title.textContent = isDaily ? "Daily puzzle" : "Tactics";
        this.goal.textContent = puzzle.side + " to move, reach the top";
        this.goal.hidden = false;
        this.status.textContent = {
            ready: "Find the only winning move.",
            wrong: refuted ? name(refuted[0]) + " looks right, but it loses to " + name(refuted[1]) + "." : "That move loses.",
            solved: "Correct. Follow the winning line.",
            revealed: "Follow the winning line."
        }[result];
        this.detail.textContent = [puzzle.winIn ? "Win in " + puzzle.winIn : null,
            puzzle.winIn && puzzle.difficulty ? "Difficulty " + puzzle.difficulty + "/5" : null,
            puzzle.board.map || `${puzzle.board.rows} × ${puzzle.board.cols}`].filter(Boolean).join(" · ");
        this.daily.hidden = isDaily;
        this.next.hidden = false;
        this.retry.hidden = result !== "wrong" && result !== "revealed";
        this.answer.hidden = showLine;
        this.analyze.hidden = false;
        this.line.hidden = !showLine;
        this.back.disabled = ply === 0;
        this.forward.disabled = ply === puzzle.line.length;
        this.step.textContent = QTactics.stepText(puzzle, ply, QAnalysis.notation);
    }
}
