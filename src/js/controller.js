"use strict";

/*
* Controller part in the MVC pattern
*/
class Controller {
    constructor(uctConst, aiDevelopMode = false) {
        this.aiDevelopMode = aiDevelopMode;
        if (this.aiDevelopMode) {
            console.log('Welcome to AI Develop Mode!');
        }
        this.game = null;
        this.gameHistory = null;
        this.gameHistoryTrashCan = null;  // For Redo
        this.view = new View(this, this.aiDevelopMode);
        this.worker = null;
        this.aiThinking = false;  // a move request is out and its reply has not come back
        this.resigned = false;    // you resigned this game
        this.botResigned = false; // the bot gave up and you accepted: your win
        this.giveUp = null;       // null, "offered" (the bot offers to give up) or "declined" (no more offers this game)
        this.online = null;       // the OnlineGames session while a friend game is on the board (labs)
        this.numOfMCTSSimulations = null;
        this.uctConst = uctConst;
        if (!aiDevelopMode && typeof GameRecorder !== "undefined") GameRecorder.closeStale(this.view.labs);
        this.recorder = (!aiDevelopMode && typeof GameRecorder !== "undefined") ? new GameRecorder() : null;
        if (!aiDevelopMode) this.view.measureDeviceSpeed();
    }

    setNewWorker() {
        if (this.worker !== null) {
            this.worker.terminate();
        }
        // Perfect (labs) runs in a worker that adds solved maps to the usual bot. Four-player bots have their own.
        this.worker = new Worker(this.game?.fourBots ? "js/four-worker.js" : this.numOfMCTSSimulations === "perfect" ? 'js/perfect-worker.js' : 'js/worker.js');
        this.aiThinking = false;
        const worker = this.worker;
        const onMessageFunc = function(event) {
            if (worker !== this.worker) return;
            const data = event.data;
            if (typeof(data) === "number") {
                this.view.adjustProgressBar(data * 100);
            } else if (Array.isArray(data)) {
                this.aiThinking = false;
                this.doMove(data);
            } else {
                // Worker replies can carry a win estimate.
                this.aiThinking = false;
                this.workerRetried = false;
                if (data.move) this.doMove(data.move, data.stats);
                else this.view.printMessage(this.game?.fourBots ? "The bot has no legal move"
                    : this.view.gameLevel + " AI has no legal move");
            }
        }
        this.worker.onmessage = onMessageFunc.bind(this);
        this.worker.onerror = function(error) {
            // A worker replaced by undo or a new game can still report a load error: ignore it.
            if (worker !== this.worker) return;
            console.log('Worker error: ' + error.message + '\n');
            // A crashed bot used to leave the game stuck on its turn (review 12/5). Start a fresh worker and ask again,
            // once. A second crash in a row says so instead of looping.
            const retry = this.aiThinking && !this.workerRetried;
            this.setNewWorker();
            if (retry) { this.workerRetried = true; this.aiDo(); }
            else this.view.printMessage("The bot ran into a problem. Try Undo, or start a new game.");
        }.bind(this);
    }

    pauseForAnalysis() {
        if (this.worker !== null) this.worker.terminate();
        this.worker = null;
        this.aiThinking = false;
        this.view.adjustProgressBar(0);
    }

    resumeAfterAnalysis() {
        if (this.game === null || this.resigned || this.botResigned) return;
        this.prepareWorker();
        // Keep a worker ready for undo from the result.
        if (this.game.winner !== null || this.game.draw) return;
        this.continueTurn();
        this.ponder();
    }

    // An unfinished saved game, rebuilt move by move, so undo goes back through the whole game.
    resumeGame(record) {
        this.online?.detach();
        const positions = QAnalysis.replay(record);
        const current = record.switches?.at(-1);
        const level = current?.level ?? record.level;
        this.numOfMCTSSimulations = level === "expert" || level === "perfect" ? level : Number(level);
        this.resigned = false;
        this.botResigned = false;
        this.giveUp = record.giveUp?.answer === "declined" ? "declined" : null;
        const m = record.map;
        this.map = m ? (m.side === 2 ? QMaps.rotate(m.map) : QMaps.clean(m.map)) : null;
        this.gameHistory = positions;
        this.gameHistoryTrashCan = [];
        const last = positions.at(-1);
        this.game = last.constructor.clone(last);
        if (current) {
            this.view.gameLevel = current.levelName;
            this.setPlayerSide(current.side);
        }
        this.chances = [undefined, ...record.moves.map((m, i) => {
            const chance = Controller.winChance(m.stats);
            // The bot that supplied this estimate may now be the player's pawn.
            return current && chance !== undefined && positions[i].pawnOfTurn.isHumanPlayer ? 1 - chance : chance;
        })];
        this.prepareWorker();
        if (this.recorder) this.recorder.resume(record);
        this.view.game = this.game;
        this.view.render();
        this.continueTurn();
        this.ponder();
    }

    // fences: {human, bot} starting fences for an odds game, or null for 10 each.
    startNewGame(isHumanPlayerFirst, numOfMCTSSimulations, fences = null, map = null, side = 1, headStart = 0, options = {}) {
        this.online?.detach();
        this.numOfMCTSSimulations = numOfMCTSSimulations;
        this.resigned = false;
        this.botResigned = false;
        this.giveUp = null;
        this.map = map ? (side === 2 ? QMaps.rotate(map) : QMaps.clean(map)) : null;
        // Fence counts come per color, White's as human and Black's as bot, so playing Black (side 2) swaps them, as
        // QMaps.rotate does for a map's own counts (his asks, 2026-12-05: an asymmetric map balanced by giving one side
        // more fences; New game's counts are White's and Black's too).
        if (fences && side === 2) fences = {human: fences.bot, bot: fences.human};
        const four = this.map?.players === 4 || options.type === "local-four" || options.type === "local-hill";
        if (this.map && !four && !fences) fences = {human: this.map.walls.bottom, bot: this.map.walls.top};
        const type = this.map?.players === 4 ? "local-four" : options.type;
        this.game = four ? new FourPlayerGame(type, {...options, map: this.map})
            : new Game(isHumanPlayerFirst, false, fences, this.map, headStart, options);
        this.prepareWorker();
        this.gameHistory = [];
        this.gameHistoryTrashCan = [];
        this.chances = [];  // chances[k]: your chance to win after ply k, from the bot's estimate (view.js shows it)
        if (this.aiDevelopMode) {
            this.game.board.pawns[0].isHumanPlayer = true;
            this.game.board.pawns[1].isHumanPlayer = true;
        }
        this.gameHistory.push(this.game.constructor.clone(this.game));
        if (this.recorder) this.recorder.start(numOfMCTSSimulations, isHumanPlayerFirst, this.view.gameLevel, fences, map, side,
            headStart, four ? {...options, type, fourBots: this.game.fourBots} : options);
        this.view.game = this.game;
        this.view.render();
        if (this.aiDevelopMode) {
            this.renderDistancesForAIDevelopMode();
        }
        this.continueTurn();
    }

    isLocalGame() {
        return !!this.game && this.game.type?.startsWith("local-");
    }

    canChangeBot() {
        return this.view.labs && !this.aiDevelopMode && !this.online && this.game?.type === "bot" &&
            !this.game.winner && !this.game.draw && !this.view.analysis?.positions && !this.view.tactics?.opened;
    }

    // Side 1 is White. Keep the original map orientation (isHumanSide) and move ownership
    // for replay, but take the current choice of pawn through undo and redo.
    setPlayerSide(side) {
        for (const game of [this.game, ...this.gameHistory, ...this.gameHistoryTrashCan]) {
            for (const pawn of game.board.pawns) pawn.isHumanPlayer = pawn.index === side - 1;
        }
    }

    changeBot(level, switchSides = false) {
        if (!this.canChangeBot() || !switchSides && level === this.numOfMCTSSimulations) return;
        const option = Object.values(this.view.levelOptions).find(([, value]) => value === level);
        if (!option) return;
        this.numOfMCTSSimulations = level;
        this.view.gameLevel = option[0];
        this.view.botPickNote = null;
        if (switchSides) {
            this.setPlayerSide(this.game.pawn0.isHumanPlayer ? 2 : 1);
            this.chances = this.chances.map(p => p === undefined ? p : 1 - p);
        }
        this.recorder?.recordSwitch(level, option[0], this.game.pawn0.isHumanPlayer ? 1 : 2);
        if (this.giveUp === "offered") this.giveUp = null;
        // Discard any search or delayed reply from the previous level or side.
        this.prepareWorker();
        this.view.adjustProgressBar(0);
        this.view.render();
        this.continueTurn();
        this.ponder();
    }

    prepareWorker() {
        if (this.isLocalGame() && !this.game.fourBots) this.pauseForAnalysis();
        else this.setNewWorker();
    }

    continueTurn() {
        if (this.aiDevelopMode || this.game.winner !== null || this.game.draw) return;
        if (!this.game.pawnOfTurn.isHumanPlayer) this.aiDo();
        else if (this.game.mustPass) this.doMove([null, null, null]);
    }

    static winChance(stats) {
        if (typeof stats?.teamChance === "number") return stats.teamChance;
        if (typeof stats?.winRate === "number" && (stats.iters > 0 || stats.solved)) return 1 - stats.winRate;
        return undefined;
    }

    // remote: a move the online server sent (it is already checked and recorded there), not one played on this board.
    doMove(move, stats, remote = false) {
        if (!this.game || this.game.winner !== null || this.game.draw) return;
        if (this.online && !remote && !this.online.canMove()) return;
        const local = this.isLocalGame(), pawn = this.game.pawnOfTurn;
        const by = local ? "player" + (pawn.index + 1) : pawn.isHumanPlayer ? "human" : "bot";
        if (this.game.doMove(move, true)) {
            this.gameHistory.push(this.game.constructor.clone(this.game));
            this.gameHistoryTrashCan = [];
            // A new move drops the estimates of any undone line, then keeps the bot's view of this position.
            // Quick opening moves (no search, not solved) carry no real estimate, so they are skipped.
            this.chances.length = this.gameHistory.length;
            this.chances[this.gameHistory.length - 1] = Controller.winChance(stats);
            if (this.recorder) {
                const pawns = this.game.board.pawns;
                const humanIndex = pawns[0].isHumanPlayer ? 0 : 1;
                this.recorder.move(by, move, stats, this.game.winner ? this.game.winner.index : null, humanIndex,
                    this.game.winMargin?.(), this.game.draw);
            }
            if (by === "bot" && this.giveUp === null && this.game.winner === null && this.botIsLost()) {
                this.giveUp = "offered";
                if (this.recorder) this.recorder.giveUp({offeredAt: this.gameHistory.length - 1});
            }
            if (this.online && !remote) this.online.send(move);
            this.view.render();
            if (this.aiDevelopMode) {
                this.renderDistancesForAIDevelopMode();
            }
            this.continueTurn();
        } else {
            // suppose that pawnMove can not be return false, if make the View perfect.
            // so if doMove return false, it's from placeWalls.
            this.view.printImpossibleWallMessage();
        }
    }

    // Undo goes back to the last earlier position where it was your turn. With a head start the bot can make the
    // first moves itself, so there may be none yet (review 12/5: Undo then emptied the history and threw).
    canUndo() {
        if (this.online) return false;  // no takebacks online
        if (this.game?.board.pawns.length === 4) return this.gameHistory.slice(0, -1).some(game =>
            game.pawnOfTurn.isHumanPlayer && !game.mustPass);
        if (this.isLocalGame()) return this.gameHistory.length > 1;
        return this.gameHistory.length > 2 && this.gameHistory.slice(0, -1).some(game => game.pawnOfTurn.isHumanPlayer);
    }

    undo() {
        if (!this.canUndo()) return;
        // Keep the worker, and the bot's search tree in it, unless it is busy on a move we are undoing.
        if (this.aiThinking) this.setNewWorker();
        this.view.adjustProgressBar(0);
        
        // this pops and pushes current game state
        this.gameHistoryTrashCan.push(this.gameHistory.pop());  
        
        let game = this.gameHistory.pop(); // this pops one-turn-before game state
        while (!game.pawnOfTurn.isHumanPlayer || game.mustPass) {
            this.gameHistoryTrashCan.push(game);
            game = this.gameHistory.pop();  // this pops last game state
        }
        this.game = game;
        this.gameHistory.push(game.constructor.clone(game));
        if (this.giveUp === "offered") this.giveUp = null;  // asked again if the bot is still lost after its next move
        if (this.recorder) this.recorder.setLength(this.gameHistory.length - 1);
        this.view.game = this.game;
        this.view.render();
        this.ponder();
    }

    // Redo steps forward to your next turn (or the end), the mirror of undo,
    // so the board never waits on an AI turn that nobody asked it to play.
    redo() {
        if (this.online || !this.gameHistoryTrashCan?.length) return;
        if (this.aiThinking) this.setNewWorker();
        do {
            this.game = this.gameHistoryTrashCan.pop();
            this.gameHistory.push(this.game.constructor.clone(this.game));
        } while (this.game.winner === null && !this.game.draw && this.gameHistoryTrashCan.length > 0 &&
            (!this.game.pawnOfTurn.isHumanPlayer || this.game.mustPass));
        if (this.giveUp === "offered") this.giveUp = null;
        if (this.recorder) {
            const winner = this.game.winner;
            const result = this.game.draw ? "draw" : !winner ? null : this.isLocalGame() ? "player" + (winner.index + 1)
                : winner.isHumanPlayer ? "human" : "bot";
            this.recorder.setLength(this.gameHistory.length - 1, result);
        }
        this.view.game = this.game;
        this.view.render();
        this.continueTurn();
        this.ponder();
    }

    // You give up: the bot wins, and the game ends where it stands (a new worker stops any thinking).
    resign() {
        if (this.online) return this.online.resign();
        if (this.aiDevelopMode || this.isLocalGame() || this.resigned || this.game.winner !== null) return;
        this.setNewWorker();
        this.view.adjustProgressBar(0);
        this.resigned = true;
        if (this.giveUp === "offered") this.giveUp = null;
        this.game.winner = this.game.board.pawns.find(p => !p.isHumanPlayer);
        if (this.recorder) this.recorder.resign();
        this.view.render();
    }

    // Abort (his ask, 2026-12-05: "if i accidentally start a match then want to leave, i should have the option... just
    // so i don't accidentally start a game, realize it's the wrong type, then have to resign"). Against the bot only,
    // and only before your third move (canAbort). The game is dropped, not lost, and New game opens.
    canAbort() {
        if (this.aiDevelopMode || !this.recorder?.rec || this.game === null || this.game.winner !== null || this.game.draw) return false;
        if (this.online) return this.online.isWaiting();  // only a game nobody has joined yet
        if (this.isLocalGame()) return true;
        return this.recorder.rec.moves.filter(m => m.by === "human").length < Controller.ABORT_BEFORE;
    }

    abort() {
        if (!this.canAbort()) return;
        const online = this.online;
        if (this.worker !== null) this.worker.terminate();
        this.worker = null;
        this.aiThinking = false;
        this.recorder.abort();
        online?.cancel();
        this.recorder.rec = null;
        this.game = null;
        this.gameHistory = null;
        this.gameHistoryTrashCan = null;
        this.giveUp = null;
        this.view.gameAborted();
    }

    // The bot gives up (his ask, 2026-12-04: "when the bot is clearly lost, it can say something like it gives up...
    // as long as the bot doesn't resign till it thinks they're fully lost"). Only Expert offers, since its estimate
    // is the one he trusts, and only when it is fully lost: its exact solver proved the loss, or it gave itself under
    // 1% on each of its last 3 moves (3% in 0.17.64 only). Its quick opening moves carry no estimate, so they never count.
    botIsLost() {
        if (this.aiDevelopMode || this.numOfMCTSSimulations !== "expert" || !this.recorder?.rec) return false;
        const searched = m => m.stats && (m.stats.iters > 0 || m.stats.solved) && typeof m.stats.winRate === "number";
        const lost = m => searched(m) && m.stats.winRate < Controller.GIVE_UP_CHANCE;
        const rec = this.recorder.rec;
        const bot = rec.moves.slice(rec.switches?.at(-1)?.ply ?? 0).filter(m => m.by === "bot");
        const last = bot.at(-1);
        if (last && last.stats?.solved && lost(last)) return true;
        return bot.length >= Controller.GIVE_UP_MOVES && bot.slice(-Controller.GIVE_UP_MOVES).every(lost);
    }

    // Accept: the bot resigns and you win, for good (no undo, like your own resign). It counts as a normal win; the
    // record keeps botResigned and no margin, since the race never finished.
    acceptGiveUp() {
        if (this.giveUp !== "offered" || this.game.winner !== null || this.resigned) return;
        this.setNewWorker();
        this.view.adjustProgressBar(0);
        this.giveUp = null;
        this.botResigned = true;
        this.game.winner = this.game.board.pawns.find(p => p.isHumanPlayer);
        if (this.recorder) this.recorder.botResign();
        this.view.render();
    }

    // Keep playing: no more offers this game, even after undo or redo.
    declineGiveUp() {
        if (this.giveUp !== "offered") return;
        this.giveUp = "declined";
        if (this.recorder) this.recorder.giveUp({answer: "declined"});
        this.view.render();
    }

    // Let the bot think about the position on your turn (the worker decides which levels do).
    ponder() {
        if (this.aiDevelopMode || this.isLocalGame() || !this.game.engineCompatible || this.game.winner !== null || !this.game.pawnOfTurn.isHumanPlayer) return;
        this.worker.postMessage({ponder: true, game: this.game, numOfMCTSSimulations: this.numOfMCTSSimulations});
    }

    aiDo() {
        if (!this.worker || this.aiThinking || this.isLocalGame() && !this.game.fourBots) return;
        this.aiThinking = true;
        // Perfect play (labs) looks up the map's table, which is keyed by the game's start.
        const start = this.numOfMCTSSimulations === "perfect" ? this.gameHistory[0] : undefined;
        this.worker.postMessage({game: this.game, start, numOfMCTSSimulations: this.numOfMCTSSimulations, uctConst: this.uctConst, aiDevelopMode: this.aiDevelopMode});
    }

    renderDistancesForAIDevelopMode() {
        //this.view.render2DArrayToBoard(AI.getShortestDistanceToEveryPosition(this.game.pawnOfTurn, this.game));
    }    
}

// You can abort until you have made this many moves.
Controller.ABORT_BEFORE = 3;
// The bot offers to give up below a 1% win chance on 3 of its moves in a row (or a proven loss).
Controller.GIVE_UP_CHANCE = 0.01; // 3% in 0.17.64 only. A dead-lost 19x19 race read 2.6% because the leaf scored it on the
// soft curve meant for races fences can still swing. 0.17.65 scores a locked race as a pure race (0.0% at o6fm 143), so
// 1% is back (his call, 12/5: "keep your original resign under 1% rule then if you got it showing 0.0 at that point").
Controller.GIVE_UP_MOVES = 3;


class AICompetition {
    constructor(isHumanPlayerFirstArrangement, numOfMCTSSimulations0, uctConst0, numOfMCTSSimulations1, uctConst1, numOfGamesToCompete = 50) {
        this.isHumanPlayerFirstArrangement = isHumanPlayerFirstArrangement;
        this.numOfGames = 0;
        this.numOfGamesToCompete = numOfGamesToCompete;
        this.ais = [
            {numOfMCTSSimulations: numOfMCTSSimulations0, uctConst: uctConst0, numWinsLight: 0, numWinsDark: 0},
            {numOfMCTSSimulations: numOfMCTSSimulations1, uctConst: uctConst1, numWinsLight: 0, numWinsDark: 0}
        ];
        this.game = null;
        this.gameHistory = []; // for view check this length propery...
        this.gameHistoryTrashCan = []; // for view check this length propery...
        this.view = new View(this, this.aiDevelopMode);
        this.worker = null;
        this.setNewWorker();
        this.startNewGame();
        this.view.htmlChooseAILevelMessageBox.classList.add("hidden");
    }

    setNewWorker() {
        if (this.worker !== null) {
            this.worker.terminate();
        }
        this.worker = new Worker('js/worker.js');
        const onMessageFunc = function(event) {
            const data = event.data;
            if (typeof(data) === "number") {
                this.view.adjustProgressBar(data * 100);
            } else {
                const move = data;
                this.doMove(move);
            }
        }
        this.worker.onmessage = onMessageFunc.bind(this);
        const worker = this.worker;
        this.worker.onerror = function(error) {
            // A worker replaced by undo or a new game can still report a load error: ignore it.
            if (worker !== this.worker) return;
            console.log('Worker error: ' + error.message + '\n');
            throw error;
        }.bind(this);
    }

    startNewGame() {
        let game = new Game(this.isHumanPlayerFirstArrangement);
        this.game = game;
        this.game.board.pawns[0].isHumanPlayer = true;
        this.game.board.pawns[1].isHumanPlayer = true;
        this.view.game = this.game;
        this.view.render();
        console.log("Game start!")
        const ai_light = this.ais[this.numOfGames%2];
        console.log(ai_light.numOfMCTSSimulations, ai_light.uctConst, "is light-colored pawn!");
        this.aiDo();
    }

    doMove(move) {
        if (this.game.doMove(move, true)) {
            this.view.render();
            if (this.game.winner === null) {
                this.aiDo();
            } else { // game ended.
                if (this.game.winner.index === 0) {
                    this.ais[(this.numOfGames % 2)].numWinsLight++;
                } else {
                    this.ais[((this.numOfGames + 1) % 2)].numWinsDark++;
                }
                this.numOfGames++;
                console.log("Game ended! Here the statistics following...")
                console.log("Number of total games:", this.numOfGames);
                console.log(this.ais[0].numOfMCTSSimulations, this.ais[0].uctConst, "numWinsLight:", this.ais[0].numWinsLight, "numWinsDark", this.ais[0].numWinsDark);
                console.log(this.ais[1].numOfMCTSSimulations, this.ais[1].uctConst, "numWinsLight:", this.ais[1].numWinsLight, "numWinsDark", this.ais[1].numWinsDark);
                if (this.numOfGames < this.numOfGamesToCompete) {
                    this.startNewGame();
                } else {
                    console.log("Competition Ended.");
                }
            }
        } else {
            // suppose that pawnMove can not be return false, if make the View perfect.
            // so if doMove return false, it's from placeWalls.
            this.view.printImpossibleWallMessage();
        }
    }

    aiDo() {
        const index = (this.numOfGames + this.game.turn) % 2 
        this.worker.postMessage({game: this.game, numOfMCTSSimulations: this.ais[index].numOfMCTSSimulations, uctConst: this.ais[index].uctConst, aiDevelopMode: false});
    }
}


