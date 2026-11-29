"use strict";

/*
* recorder.js: records each game played in the browser, so losses can be replayed and studied.
*
* Every move is saved as it happens (an abandoned game still counts): the line of play
* that stands after undos, how many undos there were, and for bot moves the bot's own
* estimate of its winning chances. Games are kept in this browser's localStorage, and also
* sent to the server, but only when the server says it collects them (GET api/ping).
* A plain static host such as GitHub Pages has no such endpoint, so nothing leaves the device there.
*/
class GameRecorder {
    constructor() {
        this.rec = null;
        this.upload = false;
        try {
            fetch("api/ping", {cache: "no-store"})
                .then(r => r.ok ? r.json() : null)
                .then(j => { this.upload = !!(j && j.collectsGames); if (this.upload) this.flushAll(); })
                .catch(() => {});
        } catch (e) { /* no fetch: local only */ }
    }

    start(level, humanFirst) {
        const now = new Date();
        this.rec = {
            id: now.toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 6),
            started: now.toISOString(), updated: now.toISOString(),
            level: String(level), humanFirst: !!humanFirst,
            moves: [],     // line of play: {by: "human"|"bot", move: game.js move, stats?}
            trash: [],     // undone moves, for redo
            branches: [],  // every line he undid: {at: ply it branched from, moves: [...]}
            undos: 0, redos: 0,
            seq: 0,        // bumped on every save, so the server keeps the newest copy
            result: null,  // "human" | "bot" once the game ends
            ua: navigator.userAgent.slice(0, 120),
        };
        this.save();
    }

    move(by, move, stats, winnerIndex, humanIndex) {
        if (!this.rec) return;
        const m = {by, move};
        if (stats) m.stats = stats;
        this.rec.moves.push(m);
        this.rec.trash = [];
        if (winnerIndex !== null && winnerIndex !== undefined) this.rec.result = winnerIndex === humanIndex ? "human" : "bot";
        this.save();
    }

    // Undo/redo mirror the controller's game-state stacks: keep the line equal to the board.
    setLength(n) {
        if (!this.rec) return;
        if (n < this.rec.moves.length) {
            this.rec.undos++;
            // Keep what was undone: the lines he tried and backed out of, with the bot's replies.
            if (this.rec.branches.length < 300) this.rec.branches.push({at: n, moves: this.rec.moves.slice(n)});
            while (this.rec.moves.length > n) this.rec.trash.push(this.rec.moves.pop());
            this.rec.result = null;
        } else {
            if (n > this.rec.moves.length) this.rec.redos++;
            while (this.rec.moves.length < n && this.rec.trash.length) this.rec.moves.push(this.rec.trash.pop());
        }
        this.save();
    }

    save() {
        const r = this.rec;
        if (!r) return;
        r.updated = new Date().toISOString();
        r.seq++;
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            all[r.id] = Object.assign({}, r, {sent: false});
            const ids = Object.keys(all).sort();
            while (ids.length > 200) delete all[ids.shift()];
            localStorage.setItem("quoridorGames", JSON.stringify(all));
        } catch (e) { /* storage full or blocked: keep going */ }
        if (this.upload) this.send(r);
    }

    send(r) {
        const body = JSON.stringify(Object.assign({}, r, {trash: undefined}));
        fetch("api/games", {method: "POST", headers: {"Content-Type": "application/json"}, body})
            .then(res => { if (res.ok) this.markSent(r.id, r.updated); })
            .catch(() => {});
    }

    markSent(id, updated) {
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            if (all[id] && all[id].updated === updated) { all[id].sent = true; localStorage.setItem("quoridorGames", JSON.stringify(all)); }
        } catch (e) { /* ignore */ }
    }

    // Games played while the server was unreachable get sent once it is back.
    flushAll() {
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            for (const id of Object.keys(all)) if (!all[id].sent && all[id].moves.length) this.send(all[id]);
        } catch (e) { /* ignore */ }
    }
}
