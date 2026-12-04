"use strict";

class AnalysisBoard {
    constructor(view) {
        this.view = view;
        this.panel = document.getElementById("analysis_panel");
        this.app = this.panel.closest(".app");
        this.movesList = document.getElementById("analysis_moves");
        this.graph = document.getElementById("analysis_graph");
        this.progress = document.getElementById("analysis_progress");
        this.exit = document.getElementById("analysis_exit");
        this.resultButton = document.getElementById("result_analyze");
        this.aboutButton = document.getElementById("about_button");
        this.positions = null;
        this.worker = null;

        this.exit.onclick = () => this.close();
        this.resultButton.onclick = () => this.open(view.controller.recorder.rec, this.resultButton);
        this.buttons = Array.from(this.panel.querySelectorAll(".analysis_nav button"));
        const [start, back, forward, end] = this.buttons;
        start.onclick = () => this.jump(0);
        back.onclick = () => this.jump(this.ply - 1);
        forward.onclick = () => this.jump(this.ply + 1);
        end.onclick = () => this.jump(this.moves.length);
        document.addEventListener("keydown", e => {
            if (!this.positions || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            this.jump(this.ply + (e.key === "ArrowLeft" ? -1 : 1));
        });
        this.graph.onclick = e => {
            if (!this.quick.length) return;
            const rect = this.graph.getBoundingClientRect();
            const x = (e.clientX - rect.left) * 320 / rect.width;
            this.jump(Math.min(this.quick.length - 1, Math.round((x - 36) * this.moves.length / 276)));
        };
    }

    levelName(record) {
        const level = Object.values(this.view.levelOptions).find(([, id]) => String(id) === String(record.level));
        return record.levelName || (level ? level[0] : "Unknown level");
    }

    canReplay(record) {
        const map = record.map?.map, size = map?.size ?? 9;
        return Game.supportsMap(map) || (map?.width ?? size) !== size;
    }

    showSavedGames() {
        const list = document.getElementById("saved_games_list");
        list.replaceChildren();
        const games = Object.values(GameRecorder.savedGames()).sort((a, b) => b.started.localeCompare(a.started));
        for (const record of games) {
            const button = document.createElement("button");
            button.type = "button";
            const date = new Date(record.started).toLocaleDateString();
            const result = record.resigned ? "Resigned" : record.result === "human" ? "Win"
                : record.result === "bot" ? "Loss" : "Unfinished";
            button.textContent = date + " · " + this.levelName(record) + " · " + result;
            if (record.headStart) button.textContent += " · " + View.headStartLabel(record.headStart);
            if (this.canReplay(record)) {
                button.onclick = () => this.open(record, this.aboutButton);
            } else {
                button.disabled = true;
                const note = document.createElement("small");
                note.className = "small";
                note.textContent = View.ANALYSIS_MAP_NOTE;
                button.appendChild(note);
            }
            if (result !== "Unfinished" || !record.moves.length) { list.appendChild(button); continue; }
            const resume = document.createElement("button");
            resume.type = "button";
            resume.className = "continue";
            resume.textContent = "Continue";
            resume.setAttribute("aria-label", "Continue " + button.textContent);
            resume.onclick = () => {
                try { this.view.resumeGame(record); } catch (e) { alert("This saved game could not be continued."); }
            };
            const row = document.createElement("div");
            row.className = "saved_game_row";
            row.append(button, resume);
            list.appendChild(row);
        }
    }

    open(record, returnFocus) {
        if (!this.canReplay(record)) return;
        try {
            this.positions = QAnalysis.replay(record);
        } catch (e) {
            alert("This saved game could not be replayed.");
            return;
        }
        this.moves = record.moves;
        this.canAnalyze = this.positions[0].engineCompatible;
        this.quick = [];
        this.deep = [];
        this.ply = null;
        this.returnFocus = returnFocus;
        const view = this.view;
        this.playLevel = view.gameLevel;
        this.newGameWasOpen = !view.htmlNewGameBox.classList.contains("hidden");
        this.resultWasOpen = !view.htmlResultBox.classList.contains("hidden");
        view.controller.pauseForAnalysis();
        View.removePreviousFadeInoutBox();
        for (const box of [view.htmlAboutBox, view.htmlNewGameBox, view.htmlResultBox]) box.classList.add("hidden");
        this.app.classList.add("analyzing");
        this.panel.classList.toggle("replay_only", !this.canAnalyze);
        this.panel.hidden = false;
        view.gameLevel = this.levelName(record);
        this.renderMoveList();
        document.getElementById("analysis_curve").removeAttribute("points");
        this.progress.textContent = this.canAnalyze ? "Quick pass · 0/" + this.positions.length + " positions" : View.ANALYSIS_MAP_NOTE;
        this.jump(0);
        this.exit.focus();

        if (!this.canAnalyze) return;
        try {
            const worker = new Worker("js/analysis-worker.js");
            this.worker = worker;
            worker.onmessage = ({data}) => {
                if (worker === this.worker) this.receive(data);
            };
            worker.onerror = () => {
                if (worker === this.worker) this.progress.textContent = "Analysis could not finish.";
            };
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                headStart: record.headStart, moves: this.moves});
        } catch (e) {
            this.progress.textContent = "Analysis could not start.";
        }
    }

    close() {
        if (this.worker) this.worker.terminate();
        this.worker = null;
        this.positions = null;
        this.panel.hidden = true;
        this.app.classList.remove("analyzing");

        const view = this.view;
        view.gameLevel = this.playLevel;
        view.game = view.controller.game;
        if (view.game) view.render();
        else view.renderBoard();
        if (this.newGameWasOpen) view.showNewGameBox();
        else if (this.resultWasOpen) view.htmlResultBox.classList.remove("hidden");
        view.controller.resumeAfterAnalysis();
        this.returnFocus.focus();
    }

    renderMoveList() {
        this.movesList.replaceChildren();
        this.moveButtons = this.moves.map(({by, move}, i) => {
            const button = document.createElement("button");
            button.type = "button";
            button.onclick = () => this.jump(i + 1);
            button.textContent = (i + 1) + ". " + QAnalysis.notation(move, this.positions[0].size);
            button.title = by === "human" ? "You" : "Bot";
            const mark = document.createElement("span");
            mark.className = "analysis_mark " + by;
            button.appendChild(mark);
            this.movesList.appendChild(button);
            return button;
        });
        this.movesList.scrollTop = 0;
    }

    jump(ply) {
        ply = Math.max(0, Math.min(this.moves.length, ply));
        if (ply === this.ply) return;
        this.moveButtons[this.ply - 1]?.removeAttribute("aria-current");
        this.ply = ply;
        const button = this.moveButtons[ply - 1];
        if (button) {
            button.setAttribute("aria-current", "step");
            const list = this.movesList;
            if (button.offsetTop < list.scrollTop) list.scrollTop = button.offsetTop;
            if (button.offsetTop + button.offsetHeight > list.scrollTop + list.clientHeight) {
                list.scrollTop = button.offsetTop + button.offsetHeight - list.clientHeight;
            }
        } else {
            this.movesList.scrollTop = 0;
        }
        const [start, back, forward, end] = this.buttons;
        start.disabled = back.disabled = ply === 0;
        forward.disabled = end.disabled = ply === this.moves.length;
        document.getElementById("analysis_ply").textContent = "Ply " + ply + " / " + this.moves.length;
        this.view.game = this.positions[ply];
        this.view.renderBoard();
        if (this.canAnalyze) this.renderCurrent();
    }

    receive(data) {
        const deep = data.searches === QAnalysis.DEEP_SEARCHES;
        const pass = deep ? this.deep : this.quick;
        const ply = data.ply, count = ply + 1, total = this.positions.length;
        pass[ply] = data;
        if (ply > 0) {
            // Both ends of the move must use the same search count.
            const mark = this.moveButtons[ply - 1].lastElementChild;
            const symbol = QAnalysis.mistakeMark(pass[ply - 1].humanChance, data.humanChance, this.moves[ply - 1].by);
            mark.textContent = symbol;
            mark.title = {"?!": "Inaccuracy", "?": "Mistake", "??": "Blunder"}[symbol] || "";
        }
        const phase = deep || count === total ? "Deep" : "Quick";
        const done = deep || count < total ? count : 0;
        this.progress.textContent = deep && count === total ? "Analysis complete"
            : phase + " pass · " + done + "/" + total + " positions";
        document.getElementById("analysis_curve").setAttribute("points", this.quick.map((result, i) =>
            this.graphX(i) + "," + this.graphY(this.deep[i] || result)).join(" "));
        if (ply === this.ply) this.renderCurrent();
    }

    graphX(ply) { return 36 + 276 * ply / Math.max(1, this.moves.length); }
    graphY(result) { return 78 - 68 * result.humanChance; }

    renderCurrent() {
        const result = this.deep[this.ply] || this.quick[this.ply];
        const move = result && result.bestMove;
        this.view.renderBestMove(move);
        document.getElementById("analysis_best").textContent = this.view.game.winner !== null
            ? "Game over" : move ? "Best move " + QAnalysis.notation(move) : "Best move …";
        document.getElementById("analysis_chance").textContent = result
            ? "Your win chance " + Math.round(result.humanChance * 100) + "%" : "Your win chance …";
        const x = this.graphX(this.ply);
        const cursor = document.getElementById("analysis_cursor");
        cursor.setAttribute("d", "M" + x + " 10V78");
        const point = document.getElementById("analysis_point");
        point.classList.toggle("pending", !result);
        if (result) {
            point.setAttribute("cx", x);
            point.setAttribute("cy", this.graphY(result));
        }
    }
}
