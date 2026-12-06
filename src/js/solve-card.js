"use strict";

// Labs: perfect play on small maps (solve-map.js). Under the Map on the new-game card, a small map gets one line:
// "Solve this map", then who wins with perfect play. Solving unlocks the Perfect bot level. The work runs in
// solve-worker.js, and solved tables stay in IndexedDB.
class SolveCard {
    constructor(view) {
        this.view = view;
        this.el = document.getElementById("map_solve");
        this.worker = null;
        this.sig = null;
        this.solved = false;
    }

    // The start the card would make now, from White's side (both sides share one table).
    startGame() {
        const v = this.view, map = v.mapEditor?.map ? QMaps.clean(v.mapEditor.map) : null;
        if (!map || v.setupType === "local-four") return null;
        const squares = map.size * (map.width ?? map.size) - (map.barriers?.length ?? 0);
        if (squares > 32) return null;
        try {
            return new Game(true, false, {...v.fences}, map, View.humanHeadStart(v.headStart, 1));
        } catch (e) {
            return null;
        }
    }

    // Called whenever the card's board changes (View.previewMap).
    refresh() {
        const v = this.view, game = this.startGame();
        const sig = game ? JSON.stringify([v.mapEditor.map, v.fences, v.headStart]) : null;
        if (sig === this.sig) return;
        this.sig = sig;
        this.setSolved(false);
        this.worker?.terminate();
        this.worker = null;
        this.show("");
        if (game) this.ask(game, true);
        else if (v.levelId === "perfect_level") v.selectLevel("expert_level");
    }

    ask(game, check) {
        this.worker?.terminate();
        let worker;
        try { worker = this.worker = new Worker("js/solve-worker.js"); } catch (e) { return; }
        worker.onmessage = ({data}) => {
            if (worker !== this.worker) return;
            if (data.progress !== undefined) { this.show("Solving this map… " + Math.round(data.progress * 100) + "%"); return; }
            worker.terminate();
            this.worker = null;
            if (data.error) this.show("Could not solve this map: " + data.error);
            else if (data.solved) {
                this.setSolved(true);
                this.show(SolveCard.verdict(data.result, game.pawnIndexOfTurn));
            } else if (data.fits) {
                this.show("", "Solve this map", () => {
                    this.show("Solving this map…");
                    this.ask(game, false);
                }, " for perfect play (" + SolveCard.megabytes(data.bytes) + ")");
            } else {
                // Perfect can't play this map, so the picked level goes back to Expert rather than pretending (also above).
                if (this.view.levelId === "perfect_level") this.view.selectLevel("expert_level");
                this.show(data.bytes ? "Too big to solve here (" + SolveCard.megabytes(data.bytes) + ")" : "Too big to solve here");
            }
        };
        worker.onerror = () => { if (worker === this.worker) this.show("Could not solve this map"); };
        worker.postMessage({game, check});
    }

    // "White wins in 12 moves with perfect play": mover is the side to move at the start (0 = White).
    static verdict(result, mover) {
        if (!result) return "Solved: perfect play is ready";
        if (result.result === "draw") return "Perfect play is a draw: neither side can force a win";
        const winner = (result.result === "win") === (mover === 0) ? "White" : "Black";
        return winner + " wins in " + result.plies + " moves with perfect play";
    }

    static megabytes(bytes) { return Math.max(1, Math.round(bytes / 1048576)) + " MB"; }

    show(text, buttonText = null, onClick = null, after = "") {
        this.el.textContent = text;
        if (buttonText) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "ng_howto";
            button.textContent = buttonText;
            button.onclick = onClick;
            this.el.append(button, after);
        }
        this.el.hidden = !text && !buttonText;
    }

    setSolved(on) {
        if (this.solved === on) return;
        this.solved = on;
        this.view.renderLevel();
    }
}
