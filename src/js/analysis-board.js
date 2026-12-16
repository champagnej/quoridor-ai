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
        this.node = null;
        this.live = null;

        this.exit.onclick = () => this.close();
        // The top bar is hidden, so a caller to return to (a Tactics puzzle) gets its own button in the panel.
        this.backToCaller = document.getElementById("analysis_back");
        this.backToCaller.onclick = () => this.close();
        // The step dots show only once he picks the pawn to move, by a click or a drag, like lichess and chess.com
        // (his ask, 2026-12-04: "only when you click the player, or click/drag the player").
        this.drag = null;
        view.htmlBoardTable.addEventListener("pointerdown", e => this.pawnDown(e));
        window.addEventListener("pointermove", e => this.pawnDrag(e));
        window.addEventListener("pointerup", e => this.pawnUp(e));
        window.addEventListener("pointercancel", () => this.pawnUp(null));
        try { this.showBest.checked = localStorage.getItem("quoridorBestMoves") === "on"; } catch (e) {}
        this.showBest.onchange = () => {
            try { localStorage.setItem("quoridorBestMoves", this.showBest.checked ? "on" : "off"); } catch (e) {}
            if (this.positions) this.renderCurrent();
        };
        try { this.infinite.checked = localStorage.getItem("quoridorInfinite") === "on"; } catch (e) {}
        this.infinite.onchange = () => {
            try { localStorage.setItem("quoridorInfinite", this.infinite.checked ? "on" : "off"); } catch (e) {}
            this.updateLive();
            if (this.positions && this.canAnalyze) this.renderCurrent();
        };
        this.returnToGame.onclick = () => {
            this.jump(this.ply);
            this.showBest.focus();
        };
        this.resultButton.onclick = () => this.open(view.controller.recorder.rec, this.resultButton);
        this.buttons = Array.from(this.panel.querySelectorAll(".analysis_nav button"));
        const [start, back, forward, end] = this.buttons;
        start.onclick = () => this.jump(0);
        back.onclick = () => this.step(-1);
        forward.onclick = () => this.step(1);
        end.onclick = () => {
            let node = this.node;
            while (node.children.length) node = node.children[0];
            this.select(node);
        };
        // Space walks a tactic (his ask, 2026-12-07). It is taken on both keydown and keyup, so it never scrolls the page
        // or presses whichever button has focus.
        const spaceHere = e => e.code === "Space" && this.positions && this.record.type === "tactics" &&
            !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !document.querySelector("dialog[open]");
        document.addEventListener("keydown", e => {
            if (!spaceHere(e)) return;
            e.preventDefault();
            if (!e.repeat) this.space();
        }, true);
        document.addEventListener("keyup", e => { if (spaceHere(e)) e.preventDefault(); }, true);
        document.addEventListener("keydown", e => {
            if (!this.positions || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            this.step(e.key === "ArrowLeft" ? -1 : 1);
        });
        this.copyLink = document.getElementById("analysis_copy_link");
        this.copyLink.onclick = () => this.copyPositionLink();
        this.exportButton = document.getElementById("analysis_export");
        this.exportButton.onclick = () => GameRecorder.exportOne(this.record);
        window.addEventListener("hashchange", () => this.openLink());
        this.graph.onclick = e => {
            if (!this.quick.length) return;
            const rect = this.graph.getBoundingClientRect();
            const x = (e.clientX - rect.left) * 320 / rect.width;
            this.jump(Math.min(this.quick.length - 1, Math.round((x - 36) * this.moves.length / 276)));
        };
    }

    // Position links (his ask, 2026-12-05: "can you link the positions so i can get to them easily?"): #game=9qmm&ply=8
    // opens that saved game here at ply 8. The code is the last part of the record's id; the whole id works too. Games
    // live in this browser only (the server takes games in but has no way to read them back), so a game played on
    // another device is not found. Like the map links, the hash is cleared once read. QAnalysis reads the link.
    // Copy link now makes a shared link, #g=..., that carries the whole game, so it opens on any device (his ask,
    // 2026-12-05: "if my brother sends me his game he plays, is there an easy way to do that so i can analyze it?").
    // A shared game opens for study only: it isn't added to this device's games or sent anywhere.
    async openLink() {
        const link = QAnalysis.parseLink(location.hash);
        if (!link) return;
        history.replaceState(history.state, "", location.pathname + location.search);
        let record;
        if (link.packed) {
            try { record = await QAnalysis.unpackGame(link.packed); } catch (e) { record = null; }
            if (!record || !record.moves.length) {
                View.printNote("This game link is broken. Ask for it again.", "link_message_box");
                return;
            }
        } else {
            record = QAnalysis.findGame(GameRecorder.savedGames(), link.code);
            if (!record || !record.moves.length) {
                View.printNote("Game " + link.code + " is not saved on this device.", "link_message_box");
                return;
            }
        }
        if (this.positions) this.close(false);
        if (!GameRecorder.canOpen(record, this.view.labs)) return;
        this.open(record, this.aboutButton);
        if (this.positions) this.jump(link.ply);
        if (record.shared) View.printNote(record.player ? "A game from " + record.player : "A shared game", "link_message_box");
    }

    // The link names the game's own position; a side line he is exploring isn't saved, so it links to where it left
    // the game. Packing is async, so the clipboard gets a promise (ClipboardItem) to keep Safari's tap permission.
    async copyPositionLink() {
        const ply = this.ply, record = this.record;
        const make = async () => location.origin + location.pathname + (GameRecorder.requiresLabs(record) ? "?labs=1" : "") + "#g="
            + await QAnalysis.packGame(record, GameRecorder.player()) + "&ply=" + ply;
        try {
            if (typeof ClipboardItem !== "undefined" && navigator.clipboard && navigator.clipboard.write) {
                await navigator.clipboard.write([new ClipboardItem({"text/plain": make().then(t => new Blob([t], {type: "text/plain"}))})]);
            } else {
                await navigator.clipboard.writeText(await make());
            }
            this.copyLink.textContent = "Link copied";
            clearTimeout(this.copyTimer);
            this.copyTimer = setTimeout(() => { this.copyLink.textContent = "Copy link"; }, 2000);
        } catch (e) {
            // Clipboard access can be blocked, for example on a phone using a local HTTP server.
            prompt("Copy this link", await make());
        }
    }

    levelName(record) {
        if (record.online) return "Online: " + record.online.names.map(n => n || "Friend").join(" vs ");
        if (record.type === "tactics") return "Tactics";
        if (record.type === "local-two") return "2 players";
        if (record.type === "local-four") return "4 players";
        if (record.type === "local-hill") return "King of the Hill";
        const level = Object.values(this.view.levelOptions).find(([, id]) => String(id) === String(record.level));
        return record.levelName || (level ? level[0] : "Unknown level");
    }

    showSavedGames() {
        const list = document.getElementById("saved_games_list");
        list.replaceChildren();
        const games = Object.values(GameRecorder.savedGames()).filter(record => GameRecorder.canOpen(record, this.view.labs))
            .sort((a, b) => b.started.localeCompare(a.started));
        for (const record of games) {
            const button = document.createElement("button");
            button.type = "button";
            const started = new Date(record.started);
            const when = started.toLocaleDateString() + " " + started.toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
            const localWinner = GameRecorder.isLocal(record) && record.result?.startsWith("player");
            const result = localWinner ? View.pawnName(record.type, Number(record.result.slice(-1)) - 1) + " wins"
                : record.aborted ? "Aborted" : record.resigned ? "Resigned" : record.botResigned ? "Win, bot resigned" : record.result === "human" ? "Win"
                : record.result === "bot" ? "Loss" : record.result === "draw" ? "Draw" : "Unfinished";
            const first = [when, record.switches?.length ? "Mixed" : this.levelName(record), result];
            if (record.headStart) first.push(GameRecorder.isLocal(record)
                ? View.colorHeadStartLabel(record.humanFirst ? record.headStart : -record.headStart)
                : View.headStartLabel(record.headStart));
            if (record.botPick) first.push("Challenge the bot");
            // Second line: the board, the fences when they aren't the board's own, and the code a position link uses
            // (his ask, 2026-12-05: "how do i see which one is called").
            let board;
            try { board = QAnalysis.boardLabel(record); } catch (e) { board = {board: "", fences: ""}; }
            const second = [board.board, board.fences].filter(Boolean).join(" · ");
            const code = record.id ? QAnalysis.linkCode(record) : "";
            const line = (cls, text) => {
                const span = document.createElement("span");
                span.className = cls;
                span.textContent = text;
                return span;
            };
            const details = line("game_details", second);
            // "Game r5f1", so the code reads as a name (fresh-visitor test, 2026-12-05).
            if (code) details.append(second ? " · " : "", line("game_code", "Game " + code));
            button.append(line("game_title", first.join(" · ")), details);
            button.setAttribute("aria-label", first.join(", ") + (second ? ", " + second.replaceAll(" · ", ", ") : "") + (code ? ", game " + code : ""));
            button.onclick = () => this.open(record, this.aboutButton);
            if (result !== "Unfinished" || !record.moves.length && !record.switches?.length) { list.appendChild(button); continue; }
            const resume = document.createElement("button");
            resume.type = "button";
            resume.className = "continue";
            resume.textContent = "Continue";
            resume.setAttribute("aria-label", "Continue " + button.getAttribute("aria-label"));
            resume.onclick = () => {
                try { this.view.resumeGame(record); } catch (e) { alert("This saved game could not be continued."); }
            };
            const row = document.createElement("div");
            row.className = "saved_game_row";
            row.append(button, resume);
            list.appendChild(row);
        }
    }

    open(record, returnFocus, options = {}) {
        if (!GameRecorder.canOpen(record, this.view.labs)) return;
        // No help during an online game: analysis opens once it is over.
        if (record.online && !record.result && !record.aborted) {
            View.printNote("Analysis opens when the online game is over.");
            return;
        }
        try {
            this.positions = QAnalysis.replay(record);
        } catch (e) {
            alert("This saved game could not be replayed.");
            return;
        }
        this.moves = QAnalysis.sideMoves(record, this.positions);
        this.record = record;
        this.canAnalyze = this.positions[0].engineCompatible;
        this.quick = [];
        this.reviewSides = null;
        this.deep = [];
        this.chances = [];
        this.marks = [];
        this.turns = null;
        this.proofs = [];
        this.ply = null;
        // The game and every side line he plays form one tree, like lichess (his ask, 2026-12-04: "it's hard for me
        // to explore my own variations"). this.main[ply] is the game's own position after ply moves.
        this.nextId = 0;
        this.main = this.positions.map((game, ply) => ({id: this.nextId++, game, ply, main: true, mainPly: ply,
            move: this.moves[ply - 1]?.move, children: []}));
        this.main.forEach((node, ply) => {
            node.parent = this.main[ply - 1] || null;
            if (this.main[ply + 1]) node.children.push(this.main[ply + 1]);
        });
        this.node = null;
        this.returnFocus = returnFocus;
        this.onReturn = options.onReturn || null;
        this.exit.textContent = options.backLabel || "Back to play";
        this.backToCaller.textContent = options.backLabel || "";
        this.backToCaller.hidden = !this.onReturn;
        const view = this.view;
        this.playLevel = view.gameLevel;
        this.newGameWasOpen = options.newGameWasOpen ?? !view.htmlNewGameBox.classList.contains("hidden");
        this.resultWasOpen = options.resultWasOpen ?? !view.htmlResultBox.classList.contains("hidden");
        view.controller.pauseForAnalysis();
        View.removePreviousFadeInoutBox();
        for (const box of [view.htmlAboutBox, view.htmlNewGameBox, view.htmlResultBox]) box.classList.add("hidden");
        this.app.classList.add("analyzing");
        this.panel.classList.toggle("replay_only", !this.canAnalyze);
        document.getElementById("analysis_report").hidden = true;
        document.getElementById("analysis_graph").setAttribute("aria-label", this.sideName("human", true) + " win chance by ply");
        this.copyLink.hidden = !record.id;
        this.exportButton.hidden = !record.id;
        this.panel.hidden = false;
        view.gameLevel = this.levelName(record);
        view.sharedName = record.shared ? GameRecorder.cleanName(record.player || "") || "Player" : null;
        document.getElementById("analysis_curve").removeAttribute("points");
        this.progress.textContent = this.canAnalyze ? "Quick pass · 0/" + this.positions.length + " positions" : this.positions[0].board.pawns.length === 4 ? "" : "This game can be replayed but not scored.";
        this.progress.classList.remove("done");
        this.proven = null;
        this.provenMarks = null;
        this.jump(options.ply ?? 0);
        this.exit.focus();
        if (view.labs && typeof QSolveMap !== "undefined") this.loadProven(record);

        if (!this.canAnalyze) return;
        try {
            const worker = new Worker("js/analysis-worker.js");
            this.worker = worker;
            worker.onmessage = ({data}) => {
                if (worker !== this.worker) return;
                if (data.turns) {
                    this.turns = data;
                    this.renderReport();
                } else if (data.proven) {
                    this.proofs[data.ply] = data;
                    if (this.node?.main && (this.node.ply === data.ply || this.node.ply === data.ply + 1)) this.renderCurrent();
                } else this.receive(data);
            };
            worker.onerror = e => {
                e.preventDefault();
                if (worker === this.worker) this.progress.textContent = "Analysis could not finish.";
            };
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                labs: !!this.view.labs, headStart: record.headStart, puzzle: record.puzzle, moves: this.moves, proven: !!this.view.labs});
        } catch (e) {
            this.progress.textContent = "Analysis could not start.";
        }
    }

    close(returnToCaller = true) {
        const onReturn = returnToCaller ? this.onReturn : null;
        this.onReturn = null;
        this.spaceWait = this.spaceUnsure = null;
        this.exit.textContent = "Back to play";
        this.stopLive();
        if (this.leadWork) this.leadWork.worker.terminate();
        this.leadWork = null;
        this.leads = null;
        if (this.worker) this.worker.terminate();
        this.worker = null;
        if (this.sideWork) this.sideWork.terminate();
        this.sideWork = null;
        this.positions = null;
        this.record = null;
        this.node = null;
        this.view.moveHandler = null;
        this.pawnUp(null);
        this.pickPawn(false);
        this.panel.hidden = true;
        this.renderLines(null);
        this.hints.setAttribute("hidden", "");
        this.app.classList.remove("analyzing");

        const view = this.view;
        view.gameLevel = this.playLevel;
        view.sharedName = null;
        if (onReturn) {
            onReturn();
            this.returnFocus?.focus();
            return;
        }
        view.game = view.controller.game;
        if (view.game) view.render();
        else view.renderBoard();
        if (!view.game || this.newGameWasOpen) view.showNewGameBox();
        else if (this.resultWasOpen) view.htmlResultBox.classList.remove("hidden");
        view.controller.resumeAfterAnalysis();
        if (returnToCaller) this.returnFocus?.focus();
    }

    // The game's moves in a grid, and under each move the side lines that replace it, in one row each; a side line's
    // own side lines show inside it in brackets, like lichess.
    renderMoveList() {
        const size = this.positions[0].size, buttons = this.moveButtons = new Map();
        const moveButton = (node, label) => {
            const button = document.createElement("button");
            button.type = "button";
            button.onclick = () => this.select(node);
            button.textContent = label;
            if (node === this.node) button.setAttribute("aria-current", "step");
            buttons.set(node, button);
            return button;
        };
        const sideLine = (first, into) => {
            for (let node = first; node; node = node.children[0]) {
                into.appendChild(moveButton(node, node.ply + ". " + QAnalysis.notation(node.move, size)));
                if (node === first) continue;
                for (const other of node.parent.children.slice(1)) {
                    const inner = document.createElement("span");
                    inner.className = "analysis_inner";
                    sideLine(other, inner);
                    into.appendChild(inner);
                }
            }
        };
        const list = [];
        this.moves.forEach(({by, move}, i) => {
            const node = this.main[i + 1];
            const button = moveButton(node, (i + 1) + ". " + QAnalysis.notation(move, size));
            const game = this.positions[i];
            button.title = GameRecorder.isLocal(this.record) ? View.seatName(game, game.pawnIndexOfTurn) : this.sideName(by);
            const mark = document.createElement("span");
            mark.className = "analysis_mark " + by;
            mark.textContent = this.marks?.[i] || "";
            mark.title = {"?!": "Inaccuracy", "?": "Mistake", "??": "Blunder"}[mark.textContent] || "";
            button.appendChild(mark);
            list.push(button);
            for (const other of this.main[i].children.slice(1)) {
                const row = document.createElement("div");
                row.className = "analysis_side";
                sideLine(other, row);
                list.push(row);
            }
        });
        const scroll = this.movesList.scrollTop;
        this.movesList.replaceChildren(...list);
        this.movesList.scrollTop = scroll;
    }

    jump(ply) {
        this.select(this.main[Math.max(0, Math.min(this.moves.length, ply))]);
    }

    step(direction) {
        const next = direction < 0 ? this.node.parent : this.node.children[0];
        if (next) this.select(next);
    }

    // The puzzle's own line steps like Forward. Off it, Space plays the engine's move once it is sure (QAnalysis.sureMove);
    // until then the position is searched deeper, Keep thinking on or off, and the move plays when it is.
    space() {
        const node = this.node, next = node.children[0];
        if (node.main && next?.main) return this.select(next);
        if (!this.canAnalyze || node.game.winner !== null) return;
        this.spaceWait = node;
        this.spaceUnsure = null;
        this.updateLive();
        this.trySpace();
        if (this.spaceWait === node || this.spaceUnsure === node) this.renderCurrent();
    }

    trySpace() {
        const node = this.spaceWait;
        if (!node || node !== this.node) return;
        const live = this.live?.key === this.liveKey() ? this.live : null;
        const move = QAnalysis.sureMove(live, node.main ? this.deep[node.ply] : node.result);
        if (move) {
            this.spaceWait = null;
            this.play(move);
        } else if (!live || live.done) {
            this.spaceWait = null;
            this.spaceUnsure = node;
            this.renderCurrent();
        }
    }

    select(node) {
        if (node === this.node) return;
        this.spaceWait = this.spaceUnsure = null;
        this.node = node;
        this.ply = node.mainPly;
        this.renderMoveList();
        const button = this.moveButtons.get(node), list = this.movesList;
        if (button) {
            if (button.offsetTop < list.scrollTop) list.scrollTop = button.offsetTop;
            if (button.offsetTop + button.offsetHeight > list.scrollTop + list.clientHeight) {
                list.scrollTop = button.offsetTop + button.offsetHeight - list.clientHeight;
            }
        } else {
            list.scrollTop = 0;
        }
        this.renderPosition();
    }

    // A move from the board or from a bot line: follow it if the tree has it, otherwise start a side line.
    addMove(node, move) {
        const same = node.children.find(child => JSON.stringify(child.move) === JSON.stringify(move));
        if (same) return same;
        if (node.game.winner !== null) return null;
        const game = node.game.constructor.clone(node.game);
        if (!game.doMove(move, true)) return null;
        const child = {id: this.nextId++, game, move, parent: node, children: [], main: false,
            mainPly: node.mainPly, ply: node.ply + 1};
        node.children.push(child);
        return child;
    }

    play(move) {
        const node = this.addMove(this.node, move);
        if (node) this.select(node);
    }

    // Clicking a bot line plays it to the move he clicked (the whole line when he clicks its score), so Forward
    // walks the rest.
    playLine(moves, upTo) {
        let node = this.node, target = null;
        for (const [i, move] of moves.entries()) {
            node = this.addMove(node, move);
            if (!node) break;
            if (i === upTo || !target) target = node;
            if (i >= upTo && upTo !== null) break;
        }
        if (target) this.select(target);
    }

    // The moves from the start to a node, the way the worker replays them.
    pathMoves(node) {
        const tail = [];
        for (; !node.main; node = node.parent) tail.unshift({move: node.move});
        return this.moves.slice(0, node.ply).concat(tail);
    }

    renderPosition() {
        const node = this.node, side = !node.main;
        const [start, back, forward, end] = this.buttons;
        start.disabled = back.disabled = !node.parent;
        forward.disabled = end.disabled = !node.children.length;
        this.returnToGame.hidden = !side;
        document.getElementById("analysis_ply").textContent = (side ? "Side line · ply " : "Ply ") + node.ply +
            (side ? "" : " / " + this.moves.length);
        const view = this.view;
        view.game = node.game;
        view.renderBoard();
        // A fence shadow left from hovering the last position would otherwise stay on this one.
        View.cancelWallShadows();
        // He can play any move on the board; it starts or follows a side line. A tap plays it at once here (no
        // Confirm button in analysis), since Back undoes it.
        view.moveHandler = move => this.play(move);
        this.pickPawn(false);
        if (node.game.winner === null) {
            const hover = view.isHoverPossible;
            view.isHoverPossible = true;
            view._renderValidNextPawnPositions();
            view._renderValidNextWalls();
            view.isHoverPossible = hover;
            // A step plays only while the pawn is picked, so a stray tap on an empty square does nothing.
            for (const cell of view.htmlBoardTable.querySelectorAll("td.pawn_move")) {
                cell.onclick = () => { if (this.pawnPicked()) this.playStep(cell); };
            }
        }
        if (this.canAnalyze) {
            this.updateSide();
            this.updateLive();
            this.updateLead();
            this.renderCurrent();
        }
    }

    // A side-line position gets one deep search of its own, kept on the node, so it has a chance and best moves
    // without Infinite.
    updateSide() {
        const node = this.node;
        if (node.main || node.result || node.game.winner !== null || this.sideWork?.node === node) return;
        if (this.sideWork) this.sideWork.terminate();
        try {
            const worker = this.sideWork = new Worker("js/analysis-worker.js");
            worker.node = node;
            worker.onmessage = ({data}) => {
                node.result = data;
                if (this.sideWork === worker) this.sideWork = null;
                if (this.node === node) {
                    this.renderCurrent();
                    this.trySpace();
                }
            };
            worker.onerror = e => { e.preventDefault(); if (this.sideWork === worker) this.sideWork = null; };
            const record = this.record;
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                labs: !!this.view.labs, headStart: record.headStart, puzzle: record.puzzle, moves: this.pathMoves(node), single: true});
        } catch (e) {
            this.sideWork = null;
        }
    }

    // Infinite analysis follows the position on the board, in the game or in a side line, and starts over when it
    // changes.
    liveKey() {
        return String(this.node.id);
    }

    updateLive() {
        const node = this.node, shown = node?.game;
        if ((!this.infinite.checked && this.spaceWait !== node) || !this.canAnalyze || !shown || shown.winner !== null) return this.stopLive();
        const key = this.liveKey();
        if (this.live?.key === key) return;
        this.stopLive();
        const moves = this.pathMoves(node);
        // A phone has less memory for the search tree: about 140 MB here, 300 MB where the browser reports 8 GB.
        const nodeLimit = (navigator.deviceMemory || 4) >= 8 ? 8e6 : 3.5e6;
        const live = this.live = {key, result: null, done: false, worker: null, rounds: 0, same: 0};
        try {
            const worker = live.worker = new Worker("js/analysis-worker.js");
            worker.onmessage = ({data}) => {
                if (this.live !== live) return;
                if (data.done) live.done = true;
                else {
                    live.same = JSON.stringify(live.result?.bestMove) === JSON.stringify(data.bestMove) ? live.same + 1 : 1;
                    live.rounds++;
                    live.result = data;
                }
                this.renderCurrent();
                this.trySpace();
            };
            worker.onerror = e => {
                e.preventDefault();
                if (this.live !== live) return;
                live.done = true;
                live.failed = true;
                this.renderCurrent();
                this.trySpace();
            };
            const record = this.record;
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                labs: !!this.view.labs, headStart: record.headStart, puzzle: record.puzzle, moves, live: true, nodeLimit});
        } catch (e) {
            live.done = live.failed = true;
        }
    }

    // The lead in moves takes about a second (a few quick searches with free moves), so each position gets its own
    // worker and the answer is kept for when he steps back to it.
    updateLead() {
        const node = this.node, shown = node?.game;
        if (!this.canAnalyze || !shown || shown.winner !== null) return;
        const key = this.liveKey();
        this.leads = this.leads || new Map();
        if (this.leads.has(key) || this.leadWork?.key === key) return;
        if (this.leadWork) this.leadWork.worker.terminate();
        const moves = this.pathMoves(node);
        try {
            const worker = new Worker("js/analysis-worker.js"), work = this.leadWork = {key, worker};
            worker.onmessage = ({data}) => {
                if (this.leadWork !== work) return;
                this.leads.set(key, data.result);
                this.leadWork = null;
                this.renderCurrent();
            };
            worker.onerror = e => { e.preventDefault(); if (this.leadWork === work) this.leadWork = null; };
            const record = this.record;
            worker.postMessage({humanFirst: record.humanFirst, fences: record.fences, map: record.map,
                labs: !!this.view.labs, headStart: record.headStart, puzzle: record.puzzle, moves, lead: true});
        } catch (e) {
            this.leadWork = null;
        }
    }

    usesColorNames() {
        return this.record.type === "local-two" || this.record.type === "tactics";
    }

    leadText(chance) {
        const long = !this.usesColorNames();
        const result = this.leads?.get(this.liveKey());
        if (result) return QAnalysis.leadWords(result.lead, chance, long);
        const race = View.raceLead(this.view.game);
        return race === null ? "" : QAnalysis.leadWords(race, chance, long);
    }

    sideName(by, possessive = false) {
        if (this.usesColorNames()) {
            const white = (by === "human") === !!this.record.humanFirst;
            return white ? "White" : "Black";
        }
        return by === "human" ? (possessive ? "Your" : "You") : "Bot";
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
            Math.round(live.result.searches / 1000) + "k searches · " + this.sideName("human") + " " +
            Math.round(live.result.humanChance * 100) + "%" : "";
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
        this.progress.classList.toggle("done", deepDone === total);
        this.resettle(ply);
    }

    // A new result can change the plies before it (QAnalysis.settle), so the marks are redone each time.
    resettle(ply = this.ply) {
        const results = Array.from(this.positions, (_, i) => this.deep[i] || this.quick[i]);
        this.chances = QAnalysis.settle(results, this.moves);
        this.losses = QAnalysis.losses(results, this.moves);
        // A move that keeps the proven result (labs, solved map) lost nothing, whatever the search guessed.
        if (this.provenMarks) this.losses = this.losses.map((loss, i) => this.provenMarks[i]?.mark ? loss : 0);
        this.marks = this.losses.map(QAnalysis.lossMark);
        // On a solved map (labs) the proven verdict replaces the search's guess for every move.
        if (this.provenMarks) this.marks = this.provenMarks.map(p => p.mark);
        this.misses = QAnalysis.misses(results, this.moves);
        this.moves.forEach((move, i) => {
            const mark = this.moveButtons.get(this.main[i + 1])?.lastElementChild;
            if (!mark) return;
            const miss = !this.marks[i] && this.misses[i];
            mark.textContent = miss ? "\u2691" : this.marks[i];
            mark.classList.toggle("miss", !!miss);
            if (this.provenMarks) { mark.textContent = this.marks[i]; mark.classList.remove("miss"); mark.title = this.provenMarks[i].title; return; }
            mark.title = miss ? "Search miss: this was the search's own pick, but the next search says it lost " +
                Math.round(this.misses[i]) + " points" : {"?!": "Inaccuracy", "?": "Mistake", "??": "Blunder"}[this.marks[i]] || "";
        });
        this.renderReport();
        document.getElementById("analysis_curve").setAttribute("points", this.chances.flatMap((chance, i) =>
            chance === undefined ? [] : [this.graphX(i) + "," + this.graphY(chance)]).join(" "));
        if (ply === this.ply) this.renderCurrent();
    }

    // Accuracy and mistakes for each side, from each move's loss against the best move at the same ply.
    renderReport() {
        const el = document.getElementById("analysis_report");
        const sides = QAnalysis.report(this.chances, this.moves, this.losses);
        const review = this.view.ratingCalibration?.review;
        if (review && !this.reviewSides && this.quick[0] && (this.record.result || this.record.resigned || this.record.botResigned) && !this.record.aborted &&
            QRatings.standard(this.record) && this.positions[0].board.pawns.length === 2) {
            const losses = QAnalysis.losses(this.quick, this.moves);
            this.reviewSides = QAnalysis.report([], this.moves, losses);
        }
        const part = (by, side) => {
            if (!side.moves) return null;
            const name = this.sideName(by);
            const marks = Object.entries(side.marks).filter(([, n]) => n).map(([mark, n]) => n + mark).join(" ");
            const span = document.createElement("span");
            const missed = this.moves.filter((m, i) => m.by === by && this.misses?.[i]).length;
            const estimate = this.reviewSides ? QRatings.reviewRating(this.reviewSides[by], review) : null;
            span.textContent = name + " " + Math.round(side.accuracy) + "%" + (marks ? " · " + marks : "") +
                (missed ? " · " + missed + "\u2691" : "") + (estimate === null ? "" : " · ~" + Math.round(estimate));
            span.title = name + ": accuracy " + Math.round(side.accuracy) + "% over " + side.moves + " moves, " +
                Math.round(side.lost) + " points of win chance lost in all" + (side.worst ? ", most at move " +
                side.worst.ply + " (" + Math.round(side.worst.drop) + " points)" : "");
            if (estimate !== null) span.title += ". Estimated game rating " + Math.round(estimate);
            if (side.worst) {
                span.classList.add("link");
                span.onclick = () => this.jump(side.worst.ply);
            }
            return span;
        };
        const parts = [part("human", sides.human), part("bot", sides.bot)].filter(Boolean);
        el.hidden = !parts.length;
        const label = document.createElement("span");
        label.textContent = "Accuracy";
        el.replaceChildren(...(parts.length ? [label, ...parts] : []));
        // Where the game was lost, when a locked waiting game proves it: the last move that changed who wins, and
        // the moves that would have kept it. Clicking goes to the position before it, where best moves show them.
        const last = this.turns?.swings.at(-1);
        if (last) {
            const size = this.positions[0].size, line = document.createElement("div");
            line.className = "analysis_turn link";
            const who = this.usesColorNames() ? this.sideName(last.by) : last.by === "human" ? "you" : "the bot";
            const count = this.turns.swings.length;
            line.textContent = "Lost by " + who + " at " + last.ply + ". " + QAnalysis.notation(last.move, size) +
                (last.wins.length ? " · " + last.wins.slice(0, 3).map(m => QAnalysis.notation(m, size)).join(" or ") + " kept it" : "") +
                (count > 1 ? " · the lead changed " + count + " times" : "");
            line.title = "Proven by solving the game exactly from these positions. Every change: " +
                this.turns.swings.map(t => t.ply + ". " + QAnalysis.notation(t.move, size)).join(", ");
            line.onclick = () => this.jump(last.ply - 1);
            el.hidden = false;
            el.appendChild(line);
        }
    }

    graphX(ply) { return 36 + 276 * ply / Math.max(1, this.moves.length); }
    graphY(chance) { return 50 - 44 * chance; }

    // Labs: a small map solved on this device (solve-map.js) makes every move here proven. The table loads from
    // IndexedDB; maps never solved stay on the search.
    async loadProven(record) {
        let sol = null;
        try {
            const start = QEngineAny.State.fromOriginal(this.positions[0]);
            if (!(await QSolveMap.solvedInfo(start))) return;
            sol = await QSolveMap.loadSolution(start);
        } catch (e) {
            console.warn("Could not load the solved map", e);
            return;
        }
        if (!sol || this.record !== record) return;
        this.proven = sol;
        const word = {win: "wins", loss: "loses", draw: "draws"}, rank = {win: 0, draw: 1, loss: 2};
        this.provenMarks = this.moves.map(({move}, i) => {
            const game = this.positions[i], state = QEngineAny.State.fromOriginal(game);
            const list = sol.moveValues(state), code = QEngineAny.fromOriginalMove(move, game.size, game.width);
            const played = list?.find(m => m.move === code);
            if (!played) return {mark: "", title: ""};
            const worse = rank[played.result] > rank[list[0].result];
            return {mark: worse ? "??" : "", title: (worse ? "Proven blunder: " : "Proven: ") + word[played.result] +
                (played.plies === null ? "" : " in " + played.plies) + (worse ? ", best " + word[list[0].result] : "")};
        });
        this.resettle();
    }

    // "Proven: White wins in 9 (b3) · 2 of 14 moves keep it · played c2 loses in 6".
    provenText(node) {
        const game = node.game;
        if (!this.proven) return this.proofText(node);
        if (game.winner !== null) return "";
        const state = QEngineAny.State.fromOriginal(game), list = this.proven.moveValues(state);
        if (!list || !list.length) return "";
        const size = game.size, name = code => QAnalysis.notation(QEngineAny.toOriginalMove(code, size, game.width), size);
        const verdict = r => r.result === "draw" ? "draws" : (r.result === "win" ? "wins in " : "loses in ") + r.plies;
        const best = list[0], keep = list.filter(m => m.result === best.result).length;
        let text = "Proven: " + (game.pawnIndexOfTurn === 0 ? "White " : "Black ") + verdict(best) + " (" + name(best.move) + ")";
        if (best.result !== "loss") text += " · " + keep + " of " + list.length + " moves keep it";
        const next = node.children[0]?.move;
        if (next) {
            const code = QEngineAny.fromOriginalMove(next, size, game.width), played = list.find(m => m.move === code);
            if (played) text += " · played " + name(code) + " " + verdict(played);
        }
        return text;
    }

    renderCurrent() {
        const node = this.node;
        const proven = document.getElementById("analysis_proven"), provenText = this.provenText(node);
        proven.hidden = !provenText;
        proven.textContent = provenText;
        const pass = node.main ? this.deep[node.ply] || this.quick[node.ply] : node.result;
        // Infinite analysis, once it has a result, speaks for the position on the board.
        const live = this.live?.key === this.liveKey() ? this.live.result : null;
        const result = live || pass;
        const move = result && result.bestMove;
        const lines = this.showBest.checked ? result?.lines : null;
        this.renderLines(lines);
        this.renderHints(!this.showBest.checked ? null : lines);
        this.renderLive();
        const pick = lines?.length && JSON.stringify(lines[0].moves[0]) !== JSON.stringify(move) ? "Bot pick " : "Best move ";
        document.getElementById("analysis_best").textContent = node.game.winner !== null
            ? "Game over" : pick + (move ? QAnalysis.notation(move, this.view.game.size) : "…") +
                (this.spaceWait === node ? " · Space is waiting…" : this.spaceUnsure === node ? " · not sure enough to play" : "");
        // The summary and the graph show the same settled chance; only a side line off the game uses its own number.
        const chance = node.main ? this.chances[node.ply] : (live || pass)?.humanChance;
        const name = this.sideName("human", true), lead = chance === undefined ? "" : this.leadText(chance);
        const percent = chance === undefined ? "…" : Math.round(chance * 100) + "%";
        document.getElementById("analysis_chance").textContent = (this.usesColorNames()
            ? name + " win chance " + percent + (lead ? " · " + lead : "")
            : (lead ? lead + " · win chance " : name + " win chance ") + percent);
        const x = this.graphX(this.ply);
        const cursor = document.getElementById("analysis_cursor");
        cursor.setAttribute("d", "M" + x + " 6V50");
        const point = document.getElementById("analysis_point");
        const settled = this.chances[this.ply];
        point.classList.toggle("pending", settled === undefined);
        if (settled !== undefined) {
            point.setAttribute("cx", x);
            point.setAttribute("cy", this.graphY(settled));
        }
    }

    // Labs, any map: what the prover showed for this game position (analysis.js proveLate), under the win chance,
    // which always stays. Only proofs arrive here, so the word "proven" never stands on a guess.
    proofText(node) {
        const p = node.main ? this.proofs?.[node.ply] : null;
        if (!p) return "";
        const who = by => this.usesColorNames() ? this.sideName(by) : by === "human" ? "you" : "the bot";
        const winner = who(p.human ? "human" : "bot");
        const wins = winner + (winner === "you" ? " win" : " wins") + (p.moves ? (p.atMost && p.moves > 1 ? " within " : " in ") + p.moves + (p.moves === 1 ? " move" : " moves") : "");
        // The move into this position threw away a proven win: it lost the game.
        const before = this.proofs[node.ply - 1], move = this.moves[node.ply - 1];
        if (before && move && before.human === (move.by === "human") && p.human !== before.human) {
            return "This move lost the game: proven, " + wins;
        }
        return "Proven: " + wins;
    }

    turnPawn() {
        const game = this.positions && this.node?.game;
        return game && game.winner === null ? this.view.htmlPawns[game.pawnIndexOfTurn] : null;
    }

    pawnPicked() { return this.view.htmlBoardTable.classList.contains("pawn_picked"); }

    pickPawn(on) { this.view.htmlBoardTable.classList.toggle("pawn_picked", on); }

    playStep(cell) { this.play([[cell.parentElement.rowIndex / 2, cell.cellIndex / 2], null, null]); }

    // Pressing the pawn to move picks it. A click on it again puts it down, and so does a press on an empty square.
    pawnDown(e) {
        const pawn = this.turnPawn();
        if (!pawn || e.button > 0) return;
        const cell = e.target.closest("td");
        if (cell?.contains(pawn)) {
            e.preventDefault();
            this.drag = {pawn, x: e.clientX, y: e.clientY, moved: false, wasPicked: this.pawnPicked()};
            this.pickPawn(true);
        } else if (!cell?.classList.contains("pawn_move")) this.pickPawn(false);
    }

    pawnDrag(e) {
        const drag = this.drag;
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        drag.pawn.classList.add("dragging");
        drag.pawn.style.transform = `translate(${dx}px, ${dy}px)`;
    }

    // A drop on a dot plays that step. A drop anywhere else leaves the pawn picked, with its dots showing.
    pawnUp(e) {
        const drag = this.drag;
        if (!drag) return;
        this.drag = null;
        drag.pawn.classList.remove("dragging");
        drag.pawn.style.transform = "";
        if (!e) return;
        const cell = drag.moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest("td.pawn_move") : null;
        if (cell && this.view.htmlBoardTable.contains(cell)) this.playStep(cell);
        else if (!drag.moved && drag.wasPicked) this.pickPawn(false);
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
                const text = moves.map(move => QAnalysis.notation(move, this.view.game.size));
                // Each move is its own target, so a click plays the line up to that move (like lichess).
                text.forEach((label, i) => {
                    if (i) line.append(" · ");
                    const step = document.createElement("span");
                    step.className = "analysis_step";
                    step.dataset.step = i;
                    step.textContent = label;
                    line.appendChild(step);
                });
                button.title = this.sideName("human", true) + " win chance " + chance.textContent + (share ? " · " + looked.textContent : "") +
                    " · " + text.join(" · ");
                button.append(chance, looked, line);
                button.onclick = e => {
                    const step = e.target.closest(".analysis_step");
                    this.playLine(moves, step ? Number(step.dataset.step) : null);
                };
                return button;
            });
            list.replaceChildren(...rows);
            this.renderedLines = lines;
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
