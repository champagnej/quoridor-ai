"use strict";

class TacticsPage {
    constructor(view) {
        this.view = view;
        this.app = document.querySelector(".app");
        this.panel = document.getElementById("tactics_panel");
        this.confirmRow = document.querySelector(".confirm_row");
        this.playControls = this.confirmRow.parentElement;
        this.title = document.getElementById("tactics_title");
        this.status = document.getElementById("tactics_status");
        this.detail = document.getElementById("tactics_detail");
        this.daily = document.getElementById("tactics_daily");
        this.next = document.getElementById("tactics_next");
        this.retry = document.getElementById("tactics_retry");
        this.answer = document.getElementById("tactics_answer");
        this.line = document.getElementById("tactics_line");
        this.back = document.getElementById("tactics_back");
        this.forward = document.getElementById("tactics_forward");
        this.step = document.getElementById("tactics_step");
        this.daily.onclick = () => this.pick(QTactics.dailyPuzzle(this.puzzles));
        this.next.onclick = () => this.pickNext();
        this.retry.onclick = () => this.showPosition(0, "ready");
        this.answer.onclick = () => this.showAnswer("revealed");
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
        this.status.textContent = "Loading puzzles…";
        this.detail.textContent = "";
        for (const el of [this.daily, this.next, this.retry, this.answer, this.line]) el.hidden = true;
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

    close() {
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
        view.game = view.controller.game;
        if (view.game) view.render();
        else view.renderBoard();
        if (!view.game || this.newGameWasOpen) view.showNewGameBox();
        else if (this.resultWasOpen) view.htmlResultBox.classList.remove("hidden");
        view.controller.resumeAfterAnalysis();
    }

    pick(puzzle) {
        this.puzzle = puzzle;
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
        const result = QTactics.checkMove(this.view.game, move, this.puzzle.move);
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
        const puzzle = this.puzzle;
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
        const isDaily = puzzle === QTactics.dailyPuzzle(this.puzzles);
        const showLine = result === "solved" || result === "revealed";
        const name = move => QAnalysis.notation(move, game.size);
        // Round 2 puzzles store the refutation of the moves a quick look likes (harness/prove-puzzles.js).
        const refuted = result === "wrong" && this.wrongMove &&
            puzzle.refutes?.find(([move]) => JSON.stringify(move) === JSON.stringify(this.wrongMove));
        this.title.textContent = isDaily ? "Daily puzzle" : "Tactics";
        this.status.textContent = {
            ready: puzzle.side + " to move. Find the only winning move.",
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
        this.line.hidden = !showLine;
        this.back.disabled = ply === 0;
        this.forward.disabled = ply === puzzle.line.length;
        this.step.textContent = ply ? `${ply}/${puzzle.line.length} · ${QAnalysis.notation(puzzle.line[ply - 1], game.size)}` :
            `Start · ${puzzle.line.length} ${puzzle.line.length === 1 ? "move" : "moves"}`;
    }
}
