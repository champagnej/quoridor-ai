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
        this.showBest = document.getElementById("analysis_show_best");
        this.infinite = document.getElementById("analysis_infinite");
        this.liveStatus = document.getElementById("analysis_live");
        this.linesList = document.getElementById("analysis_lines");
        this.hints = document.getElementById("analysis_hints");
        this.returnToGame = document.getElementById("analysis_return");
        this.resultButton = document.getElementById("result_analyze");
        this.aboutButton = document.getElementById("about_button");
        this.positions = null;
        this.worker = null;
        this.variation = null;
        this.live = null;

        this.exit.onclick = () => this.close();
        try { this.showBest.checked = localStorage.getItem("quoridorBestMoves") === "on"; } catch (e) {}
        this.showBest.onchange = () => {
            try { localStorage.setItem("quoridorBestMoves", this.showBest.checked ? "on" : "off"); } catch (e) {}
            if (this.variation) this.jump(this.ply);
            else this.renderCurrent();
        };
        try { this.infinite.checked = localStorage.getItem("quoridorInfinite") === "on"; } catch (e) {}
        this.infinite.onchange = () => {
            try { localStorage.setItem("quoridorInfinite", this.infinite.checked ? "on" : "off"); } catch (e) {}
            this.updateLive();
            if (this.positions && this.canAnalyze) this.renderCurrent();
        };
        this.returnToGame.onclick = () => {
            const index = this.variation.index;
            this.jump(this.ply);
            (this.linesList.children[index] || this.showBest).focus();
        };
        this.resultButton.onclick = () => this.open(view.controller.recorder.rec, this.resultButton);
        this.buttons = Array.from(this.panel.querySelectorAll(".analysis_nav button"));
        const [start, back, forward, end] = this.buttons;
        start.onclick = () => this.navigate(0);
        back.onclick = () => this.navigate((this.variation?.step ?? this.ply) - 1);
        forward.onclick = () => this.navigate((this.variation?.step ?? this.ply) + 1);
        end.onclick = () => this.navigate((this.variation?.positions || this.positions).length - 1);
        document.addEventListener("keydown", e => {
            if (!this.positions || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            this.navigate((this.variation?.step ?? this.ply) + (e.key === "ArrowLeft" ? -1 : 1));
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
            button.onclick = () => this.open(record, this.aboutButton);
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
        try {
            this.positions = QAnalysis.replay(record);
        } catch (e) {
            alert("This saved game could not be replayed.");
            return;
        }
        this.moves = record.moves;
        this.record = record;
        this.canAnalyze = this.positions[0].engineCompatible;
        this.quick = [];
        this.deep = [];
        this.liveResults = [];
        this.chances = [];
        this.ply = null;
        this.variation = null;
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
        this.progress.textContent = this.canAnalyze ? "Quick pass · 0/" + this.positions.length + " positions" : "This game can be replayed but not scored.";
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
        this.stopLive();
        if (this.leadWork) this.leadWork.worker.terminate();
        this.leadWork = null;
        this.leads = null;
        if (this.worker) this.worker.terminate();
        this.worker = null;
        this.positions = null;
        this.variation = null;
        this.panel.hidden = true;
        this.renderLines(null);
        this.hints.setAttribute("hidden", "");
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
        if (ply === this.ply && !this.variation) return;
        this.variation = null;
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
        this.renderPosition();
    }

    navigate(step) {
        if (!this.variation) return this.jump(step);
        this.variation.step = Math.max(0, Math.min(this.variation.positions.length - 1, step));
        this.renderPosition();
    }

    playLine(lines, index) {
        const positions = [this.positions[this.ply]];
        const game = Game.clone(positions[0]);
        for (const move of lines[index].moves) {
            if (game.winner !== null || !game.doMove(move, true)) break;
            positions.push(Game.clone(game));
        }
        if (positions.length === 1) return;
        this.variation = {lines, index, positions, step: 1};
        this.renderPosition();
        this.returnToGame.focus();
    }

    renderPosition() {
        const line = this.variation;
        const step = line ? line.step : this.ply;
        const positions = line ? line.positions : this.positions;
        const last = positions.length - 1;
        const [start, back, forward, end] = this.buttons;
        start.disabled = back.disabled = step === 0;
        forward.disabled = end.disabled = step === last;
        this.returnToGame.hidden = !line;
        document.getElementById("analysis_ply").textContent = (line ? "Line " + (line.index + 1) + " · " : "Ply ") + step + " / " + last;
        this.view.game = positions[step];
        this.view.renderBoard();
        if (this.canAnalyze) {
            this.updateLive();
            this.updateLead();
            this.renderCurrent();
        }
    }

    // Infinite analysis follows the position on the board, in the game or in a line, and starts over when it changes.
    liveKey() {
        const line = this.variation;
        return line ? this.ply + "/" + line.index + "/" + line.step : String(this.ply);
    }

    updateLive() {
        const shown = this.variation ? this.variation.positions[this.variation.step] : this.positions?.[this.ply];
        if (!this.infinite.checked || !this.canAnalyze || !shown || shown.winner !== null) return this.stopLive();
        const key = this.liveKey();
        if (this.live?.key === key) return;
        this.stopLive();
        const line = this.variation;
        const moves = this.moves.slice(0, this.ply);
        if (line) moves.push(...line.lines[line.index].moves.slice(0, line.step).map(move => ({move})));
        // A phone has less memory for the search tree: about 140 MB here, 300 MB where the browser reports 8 GB.
        const nodeLimit = (navigator.deviceMemory || 4) >= 8 ? 8e6 : 3.5e6;
        const live = this.live = {key, result: null, done: false, worker: null};
        try {
            const worker = live.worker = new Worker("js/analysis-worker.js");
            worker.onmessage = ({data}) => {
                if (this.live !== live) return;
                if (data.done) live.done = true;
                else live.result = data;
                // On the game line, infinite analysis is the deepest look at this ply, so the graph uses it too
                // (his words, 2026-12-04: "they should always match").
                if (!data.done && !line) {
                    this.liveResults[this.ply] = data;
                    this.resettle();
                } else this.renderCurrent();
            };
            worker.onerror = () => {
                if (this.live !== live) return;
                live.done = true;
                live.failed = true;
                this.renderCurrent();
            };
            const record = this.record;
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                headStart: record.headStart, moves, live: true, nodeLimit});
        } catch (e) {
            live.done = live.failed = true;
        }
    }

    // The lead in moves takes about a second (a few quick searches with free moves), so each position gets its own
    // worker and the answer is kept for when he steps back to it.
    updateLead() {
        const shown = this.variation ? this.variation.positions[this.variation.step] : this.positions?.[this.ply];
        if (!this.canAnalyze || !shown || shown.winner !== null) return;
        const key = this.liveKey();
        this.leads = this.leads || new Map();
        if (this.leads.has(key) || this.leadWork?.key === key) return;
        if (this.leadWork) this.leadWork.worker.terminate();
        const line = this.variation;
        const moves = this.moves.slice(0, this.ply);
        if (line) moves.push(...line.lines[line.index].moves.slice(0, line.step).map(move => ({move})));
        try {
            const worker = new Worker("js/analysis-worker.js"), work = this.leadWork = {key, worker};
            worker.onmessage = ({data}) => {
                if (this.leadWork !== work) return;
                this.leads.set(key, data.result);
                this.leadWork = null;
                this.renderCurrent();
            };
            worker.onerror = () => { if (this.leadWork === work) this.leadWork = null; };
            const record = this.record;
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                headStart: record.headStart, moves, lead: true});
        } catch (e) {
            this.leadWork = null;
        }
    }

    leadText() {
        const result = this.leads?.get(this.liveKey());
        if (!result) return View.raceLabel(this.view.game);
        const n = Math.round(Math.abs(result.lead));
        return n === 0 ? "You're even" : "You're " + n + (n === 1 ? " move " : " moves ") + (result.lead > 0 ? "ahead" : "behind");
    }

    stopLive() {
        if (this.live?.worker) this.live.worker.terminate();
        this.live = null;
    }

    renderLive() {
        const live = this.live;
        this.liveStatus.hidden = !live;
        if (!live) return;
        const searches = live.result ? (live.result.depth ? "depth " + live.result.depth + " · " : "") +
            Math.round(live.result.searches / 1000) + "k searches" : "";
        this.liveStatus.textContent = live.failed ? "Infinite analysis stopped"
            : live.result?.solved ? "Infinite · solved"
            : live.done ? "Infinite · stopped at " + searches + (live.result?.searches < QAnalysis.LIVE_SEARCHES.at(-1) ? " (memory limit)" : "")
            : "Infinite · " + (searches ? searches + " · " : "") + "thinking deeper…";
    }

    receive(data) {
        const deep = data.searches === QAnalysis.DEEP_SEARCHES;
        const pass = deep ? this.deep : this.quick;
        const ply = data.ply;
        pass[ply] = data;
        const total = this.positions.length;
        // Each pass runs from the last position back to the first, so count what has arrived.
        const quickDone = this.quick.filter(Boolean).length, deepDone = this.deep.filter(Boolean).length;
        this.progress.textContent = deepDone === total ? "Analysis complete"
            : quickDone < total ? "Quick pass · " + quickDone + "/" + total + " positions"
            : "Deep pass · " + deepDone + "/" + total + " positions";
        this.resettle(ply);
    }

    // A new result can change the plies before it (QAnalysis.settle), so the marks are redone each time.
    resettle(ply = this.ply) {
        this.chances = QAnalysis.settle(Array.from(this.positions, (_, i) =>
            this.liveResults[i] || this.deep[i] || this.quick[i]), this.moves);
        this.moveButtons.forEach((button, i) => {
            const before = this.chances[i], after = this.chances[i + 1];
            const symbol = before === undefined || after === undefined ? "" : QAnalysis.mistakeMark(before, after, this.moves[i].by);
            const mark = button.lastElementChild;
            mark.textContent = symbol;
            mark.title = {"?!": "Inaccuracy", "?": "Mistake", "??": "Blunder"}[symbol] || "";
        });
        this.renderReport();
        document.getElementById("analysis_curve").setAttribute("points", this.chances.flatMap((chance, i) =>
            chance === undefined ? [] : [this.graphX(i) + "," + this.graphY(chance)]).join(" "));
        if (ply === this.ply) this.renderCurrent();
    }

    // Accuracy and mistakes for each side, from the same settled chances as the graph and the marks.
    renderReport() {
        const el = document.getElementById("analysis_report");
        const sides = QAnalysis.report(this.chances, this.moves);
        const part = (name, side) => {
            if (!side.moves) return null;
            const marks = Object.entries(side.marks).filter(([, n]) => n).map(([mark, n]) => n + mark).join(" ");
            const span = document.createElement("span");
            span.textContent = name + " " + Math.round(side.accuracy) + "%" + (marks ? " · " + marks : "");
            span.title = name + ": accuracy " + Math.round(side.accuracy) + "% over " + side.moves + " moves, " +
                Math.round(side.lost) + " points of win chance lost in all" + (side.worst ? ", most at move " +
                side.worst.ply + " (" + Math.round(side.worst.drop) + " points)" : "");
            if (side.worst) {
                span.classList.add("link");
                span.onclick = () => this.jump(side.worst.ply);
            }
            return span;
        };
        const parts = [part("You", sides.human), part("Bot", sides.bot)].filter(Boolean);
        el.hidden = !parts.length;
        const label = document.createElement("span");
        label.textContent = "Accuracy";
        el.replaceChildren(label, ...parts);
    }

    graphX(ply) { return 36 + 276 * ply / Math.max(1, this.moves.length); }
    graphY(chance) { return 78 - 68 * chance; }

    renderCurrent() {
        const pass = this.deep[this.ply] || this.quick[this.ply];
        // Infinite analysis, once it has a result, speaks for the position on the board.
        const live = this.live?.key === this.liveKey() ? this.live.result : null;
        const result = live || pass;
        const move = result && result.bestMove;
        const lines = this.showBest.checked ? this.variation?.lines || result?.lines : null;
        this.renderLines(lines);
        this.renderHints(!this.showBest.checked ? null : live ? live.lines : this.variation ? null : lines);
        this.renderLive();
        this.view.renderBestMove(this.showBest.checked ? null : move);
        const pick = lines?.length && JSON.stringify(lines[0].moves[0]) !== JSON.stringify(move) ? "Bot pick " : "Best move ";
        document.getElementById("analysis_best").textContent = this.positions[this.ply].winner !== null
            ? "Game over" : pick + (move ? QAnalysis.notation(move, this.view.game.size) : "…");
        // The summary and the graph show the same settled chance; only a side line off the game uses its own number.
        const chance = this.variation ? live?.humanChance ?? pass?.humanChance : this.chances[this.ply];
        document.getElementById("analysis_chance").textContent = chance !== undefined
            ? (this.leadText() ? this.leadText() + " · win chance " : "Your win chance ") +
                Math.round(chance * 100) + "%" : "Your win chance …";
        const x = this.graphX(this.ply);
        const cursor = document.getElementById("analysis_cursor");
        cursor.setAttribute("d", "M" + x + " 10V78");
        const point = document.getElementById("analysis_point");
        const settled = this.chances[this.ply];
        point.classList.toggle("pending", settled === undefined);
        if (settled !== undefined) {
            point.setAttribute("cx", x);
            point.setAttribute("cy", this.graphY(settled));
        }
    }

    renderLines(lines) {
        const list = this.linesList;
        list.hidden = !lines?.length;
        if (this.renderedLines !== lines) {
            const rows = (lines || []).map(({moves, humanChance, share}, index) => {
                const button = document.createElement("button");
                button.type = "button";
                button.dataset.rank = index + 1;
                const chance = document.createElement("strong");
                chance.textContent = Math.round(humanChance * 100) + "%";
                const looked = document.createElement("small");
                looked.textContent = share ? Math.round(share * 100) + "% of search" : "";
                const line = document.createElement("span");
                line.textContent = moves.map(move => QAnalysis.notation(move, this.view.game.size)).join(" · ");
                button.title = "Your win chance " + chance.textContent + (share ? " · " + looked.textContent : "") +
                    " · " + line.textContent;
                button.append(chance, looked, line);
                button.onclick = () => this.playLine(lines, index);
                return button;
            });
            list.replaceChildren(...rows);
            this.renderedLines = lines;
        }
        for (const [index, button] of Array.from(list.children).entries()) {
            if (this.variation?.index === index) button.setAttribute("aria-current", "true");
            else button.removeAttribute("aria-current");
        }
    }

    renderHints(lines) {
        const svg = this.hints;
        svg.replaceChildren();
        svg.toggleAttribute("hidden", !lines?.length);
        if (!lines?.length) return;
        const game = this.view.game;
        const square = Number(getComputedStyle(svg).getPropertyValue("--long-short-ratio"));
        const pitch = square + 1;
        const center = n => n * pitch + square / 2;
        const from = game.pawnOfTurn.position;
        svg.setAttribute("viewBox", `0 0 ${game.width * pitch - 1} ${game.size * pitch - 1}`);
        // Draw the strongest hint last so it stays clear when shapes overlap.
        for (let index = lines.length - 1; index >= 0; index--) {
            const [pawn, horizontal, vertical] = lines[index].moves[0];
            const [row, col] = pawn || horizontal || vertical;
            const scale = 1 - 0.15 * index;
            const shape = document.createElementNS("http://www.w3.org/2000/svg", pawn ? "polygon" : "rect");
            shape.dataset.rank = index + 1;
            if (pawn) {
                const x = center(from.col), y = center(from.row);
                const dx = center(col) - x, dy = center(row) - y, length = Math.hypot(dx, dy);
                const ux = dx / length, uy = dy / length;
                const shaft = 0.25 * scale, head = 0.72 * scale, tip = length - 0.3;
                const neck = tip - 1.05 * scale;
                const point = (along, across) => `${x + ux * along - uy * across},${y + uy * along + ux * across}`;
                shape.setAttribute("points", [point(0, -shaft), point(neck, -shaft), point(neck, -head),
                    point(tip, 0), point(neck, head), point(neck, shaft), point(0, shaft)].join(" "));
            } else {
                const thin = 0.5 * scale, long = 2 * square + 0.5;
                shape.setAttribute("x", col * pitch + (horizontal ? 0.25 : square + (1 - thin) / 2));
                shape.setAttribute("y", row * pitch + (horizontal ? square + (1 - thin) / 2 : 0.25));
                shape.setAttribute("width", horizontal ? long : thin);
                shape.setAttribute("height", horizontal ? thin : long);
                shape.setAttribute("rx", thin / 2);
            }
            svg.appendChild(shape);
        }
    }
}
