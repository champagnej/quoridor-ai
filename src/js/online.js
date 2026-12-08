"use strict";

/*
* online.js: play a friend over the internet (labs). One game at a time is on the board; the others wait in New game >
* Online > "Your online games". The server (server/lib/online.mjs) holds the game and checks every move; this page
* shows the board, sends your moves, and asks for news with a short poll (about once a second in a live game, since the
* app has no sockets). No accounts: your seat is the per-browser guest id from recorder.js, and the other player only
* ever sees your name.
*
* The board is the app's two-human game ("local-two", no bot, no win chance), always shown with your pawn at the
* bottom. Black sees the board turned around. Moves travel in White's view, so both sides replay the same moves.
* No takebacks. Analysis opens when the game is over.
*/
class OnlineGames {
    constructor(view) {
        this.view = view;
        this.session = 0;       // changes each time a game leaves the board
        this.s = null;          // the latest state from the server, or null when no online game is on the board
        this.receivedAt = 0;    // when this page got it (Date.now()), for the clocks
        this.timer = null;
        this.ticker = null;
        this.failures = 0;
        this.pending = null;    // a move sent that the server hasn't confirmed: {ply, move}
        this.busy = false;
        this.baseUrl = null;
    }

    // Use the page's own server if it supports online games. Static hosting uses the remote server.
    base() {
        if (!this.baseUrl) {
            this.baseUrl = (async () => {
                if (location.protocol !== "file:") {
                    try {
                        const res = await fetch("api/ping", {cache: "no-store"});
                        if (res.ok) {
                            const caps = await res.json();
                            if (caps.onlineGames) return "api/";
                            if (caps.collectsGames) return null;
                        }
                    } catch (e) { /* no server here */ }
                }
                return REMOTE_GAMES;
            })();
        }
        return this.baseUrl;
    }

    async api(op, body = {}) {
        const base = await this.base();
        if (base === null) return {ok: false, unsupported: true};
        const res = await fetch(base + "online/" + op, {
            method: "POST", cache: "no-store", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({...body, guest: GameRecorder.guest(), name: GameRecorder.player() || ""}),
        });
        let data = null;
        try { data = await res.json(); } catch (e) { /* not JSON */ }
        return {ok: res.ok, status: res.status, data};
    }

    // ---- starting, joining, resuming ----

    static presets() { return [["3+2", "3+2"], ["5+3", "5+3"], ["10+5", "10+5"], ["1d", "1 day"], ["3d", "3 days"]]; }

    static timeWords(time) {
        return {"3+2": "3 minutes, 2 seconds added a move", "5+3": "5 minutes, 3 seconds added a move",
            "10+5": "10 minutes, 5 seconds added a move", "1d": "1 day a move", "3d": "3 days a move"}[time] || time;
    }

    // The creator: the board settings on New game become the game.
    async create(time) {
        const v = this.view;
        const settings = {fences: {...v.fences}, map: v.mapEditor.map || null, headStart: v.headStart};
        const res = await this.api("create", {time, settings});
        if (res.unsupported) return this.noteUnsupported();
        if (!res.ok) return this.note(res.data?.error === "too many games waiting for a friend"
            ? "You have 20 games waiting for a friend. Cancel some first." : "Couldn't make the game. Check your connection.");
        await this.open(res.data);
    }

    // A friend link opened (#online=<id>): sit down in the free seat.
    async join(id) {
        let res;
        try { res = await this.api("join", {id}); } catch (e) { return this.note("Couldn't reach the game server. Open the link again when you're online."); }
        if (res.unsupported) return this.noteUnsupported();
        if (!res.ok) {
            return this.note(res.status === 404 ? "That game link doesn't exist."
                : res.data?.error === "cancelled" ? "That game was cancelled." : "That game already has two players.");
        }
        await this.open(res.data);
    }

    async resume(id) {
        let res;
        try { res = await this.api("state", {id}); } catch (e) { return this.note("Couldn't reach the game server. Try again when you're online."); }
        if (res.unsupported) return this.noteUnsupported();
        if (!res.ok) return this.note("That online game couldn't be opened.");
        await this.open(res.data);
    }

    // Put a server state on the board. A game already saved on this device continues its own record, so a refresh
    // or a dropped connection resumes where it was.
    async open(state) {
        this.detach();
        const v = this.view, c = v.controller;
        this.s = state;
        this.receivedAt = Date.now();
        const records = Object.values(GameRecorder.savedGames()).filter(r => r.online?.id === state.id && !r.aborted);
        const compatible = records.filter(record => {
            if (record.moves.every((m, i) => JSON.stringify(m.move) === JSON.stringify(state.moves[i]))) return true;
            this.dropRecord(record);
            return false;
        });
        compatible.sort((a, b) => b.moves.length - a.moves.length || b.started.localeCompare(a.started));
        const info = this.info();
        if (compatible.length) v.showSavedGame({...compatible[0], online: info});
        else v.startNewGame(true, null, null, {type: "local-two", online: info, board: state.settings});
        c.online = this;
        this.failures = 0;
        this.pending = null;
        this.catchUp(state);
        this.syncRecord();
        this.hideSetup();
        v.render();
        this.start();
        this.showInvite();
    }

    // The record's online part: who is who, and how the game ended.
    info() {
        const s = this.s;
        return {id: s.id, kind: s.kind, time: s.time, seat: s.seat, names: s.names.slice(), reason: s.reason || null};
    }

    syncRecord() {
        const rec = this.view.controller.recorder?.rec;
        if (!rec || !this.s) return;
        const next = this.info();
        if (JSON.stringify(rec.online) === JSON.stringify(next)) return;
        rec.online = next;
        this.view.controller.recorder.save();
    }

    // A record this device can't continue (its moves aren't the server's): closed, never deleted.
    dropRecord(record) {
        try {
            const all = GameRecorder.savedGames();
            if (all[record.id]) {
                Object.assign(all[record.id], {aborted: true, sent: false, seq: (all[record.id].seq || 0) + 1});
                localStorage.setItem("quoridorGames", JSON.stringify(all));
            }
        } catch (e) { /* storage blocked */ }
    }

    hideSetup() {
        const v = this.view;
        v.htmlNewGameBox.classList.add("hidden");
        v.htmlResultBox.classList.add("hidden");
        v.htmlAboutBox.classList.add("hidden");
    }

    detach() {
        this.session++;
        this.busy = false;
        clearTimeout(this.timer);
        clearInterval(this.ticker);
        this.timer = this.ticker = null;
        this.s = null;
        this.pending = null;
        const c = this.view.controller;
        // The online game leaves the board but stays a saved, unfinished game (it goes on in your online games). The
        // board is emptied so starting another game doesn't resign or abort it.
        if (c.online === this) {
            c.online = null;
            if (c.recorder?.rec?.online) {
                c.recorder.rec = null;
                c.game = null;
                this.view.game = null;
            }
        }
        this.showInvite();
        this.paint();
    }

    ownsBoard(session) {
        return session === this.session && this.s !== null && this.view.controller.online === this;
    }

    // ---- what the board needs to know ----

    get playing() { return !!this.s && this.s.status === "playing"; }

    canMove() {
        const g = this.view.controller.game;
        return this.playing && !!g && g.winner === null && g.pawnIndexOfTurn === this.s.seat && !this.pending;
    }

    isWaiting() { return !!this.s && this.s.status === "waiting"; }

    name(seat) { return this.s?.names[seat] || (this.s && seat !== this.s.seat ? "Friend" : seat === 0 ? "White" : "Black"); }

    // The status line.
    message() {
        const s = this.s, g = this.view.controller.game;
        if (!s || !g) return "";
        const lost = this.failures >= 2 ? " · reconnecting…" : "";
        if (s.status === "waiting") return "Waiting for your friend to open the link" + lost;
        if (s.status === "cancelled") return "Game cancelled";
        if (g.winner !== null || s.status === "finished") return this.resultMessage();
        const mine = g.pawnIndexOfTurn === s.seat;
        const extra = g.extraMoves?.[g.pawnIndexOfTurn];
        return (mine ? "Your turn" + (extra ? ", " + extra + (extra === 1 ? " extra move" : " extra moves") + " after this" : "")
            : "Waiting for " + this.name(g.pawnIndexOfTurn)) + lost;
    }

    resultMessage() {
        const s = this.s, w = s.winner ?? this.view.controller.game?.winner?.index;
        if (w === null || w === undefined) return "Game over";
        const reason = s.reason === "time" ? " on time" : s.reason === "resign" ? " by resignation" : "";
        return (w === s.seat ? "You win" : this.name(w) + " wins") + reason + "!";
    }

    // Names on the player strips, and a clock under each.
    label(seat) { return this.name(seat); }

    clockText(seat) {
        const s = this.s;
        if (!s || s.status !== "playing") return s?.kind === "live" ? this.fmt(s.clocks[seat]) : "";
        if (s.kind === "live") {
            if (s.turn === seat && s.openingDeadline != null) return this.fmt(this.timeToMove(seat)) + " to move";
            return this.fmt(this.remaining(seat));
        }
        return s.turn === seat ? this.fmtDays(s.deadline - this.serverNow()) : "";
    }

    serverNow() { return this.s.now + (Date.now() - this.receivedAt); }

    // The main clock stays at its base time during the opening moves.
    remaining(seat) {
        const s = this.s, base = s.clocks[seat];
        if (s.status !== "playing" || s.openingDeadline != null || s.turn !== seat) return base;
        return Math.max(0, base - (Date.now() - this.receivedAt));
    }

    timeToMove(seat) {
        const s = this.s;
        if (s.turn === seat && s.openingDeadline != null) return Math.max(0, s.openingDeadline - this.serverNow());
        return this.remaining(seat);
    }

    fmt(ms) {
        if (ms === null || ms === undefined) return "";
        const total = Math.ceil(ms / 1000), tenths = Math.floor(ms / 100) % 10;
        if (ms < 10000 && ms > 0) return "0:0" + Math.floor(ms / 1000) + "." + tenths;
        return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
    }

    fmtDays(ms) {
        const m = Math.max(0, Math.floor(ms / 60000));
        if (m >= 1440) return Math.floor(m / 1440) + "d " + Math.floor((m % 1440) / 60) + "h";
        if (m >= 60) return Math.floor(m / 60) + "h " + (m % 60) + "m";
        return m + "m";
    }

    // Put the clocks in the player strips (the strips carry their seat in data-seat; see View.renderPlayers).
    paint() {
        this.showInvite();
        for (const strip of this.view.playerStrips) {
            let el = strip.querySelector(".player_clock");
            const seat = strip.dataset.seat;
            if (!this.s || seat === undefined || seat === "") { el?.remove(); continue; }
            if (!el) {
                el = document.createElement("span");
                el.className = "player_clock";
                strip.querySelector(".player_name").after(el);
            }
            const text = this.clockText(Number(seat));
            if (el.textContent !== text) el.textContent = text;
            el.classList.toggle("running", this.playing && this.s.turn === Number(seat));
            el.classList.toggle("low", this.s.kind === "live" && this.playing && this.s.turn === Number(seat) && this.timeToMove(Number(seat)) < 20000);
        }
    }

    // ---- the poll ----

    start() {
        clearInterval(this.ticker);
        this.ticker = setInterval(() => this.tick(), 200);
        this.schedule(0);
    }

    // The clocks repaint five times a second, and a clock that hits zero asks the server right away.
    tick() {
        if (!this.s) return;
        this.paint();
        if (this.s.kind === "live" && this.playing && this.timeToMove(this.s.turn) <= 0 && !this.busy) {
            this.schedule(0);
        }
    }

    schedule(ms) {
        clearTimeout(this.timer);
        if (!this.s || this.s.status === "finished" || this.s.status === "cancelled") return;
        this.timer = setTimeout(() => this.poll(), ms);
    }

    nextDelay() {
        const s = this.s, hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        if (this.failures) return Math.min(10000, 1000 * (this.failures + 1));
        if (s.status === "waiting") return 2000;
        if (s.kind === "corr") return hidden ? 120000 : 20000;
        if (hidden) return 5000;
        return s.turn === s.seat ? 2500 : 1000;
    }

    async poll() {
        const session = this.session;
        if (!this.ownsBoard(session) || this.busy) return;
        const id = this.s.id;
        this.busy = true;
        try {
            const pending = this.pending;
            if (pending && this.s.moves.length === pending.ply) {
                await this.post(pending.ply, pending.move);
            } else {
                const res = await this.api("state", {id, seq: this.s.seq});
                if (!this.ownsBoard(session)) return;
                if (res.ok && res.data.same) { this.failures = 0; }
                else if (res.ok) this.apply(res.data);
                else if (res.status === 404 || res.status === 403) { this.failures = 0; return; }
                else throw new Error("poll " + res.status);
            }
            if (this.ownsBoard(session)) this.failures = 0;
        } catch (e) {
            if (this.ownsBoard(session)) {
                this.failures++;
                if (this.failures === 2) this.view.render();
            }
        } finally {
            this.finishRequest(session);
        }
    }

    finishRequest(session) {
        if (!this.ownsBoard(session)) return;
        this.busy = false;
        this.schedule(this.nextDelay());
    }

    // ---- state in ----

    // Bring the board up to a server state: new moves are played in, a finished game is closed.
    apply(state) {
        if (!this.ownsBoard(this.session) || state.id !== this.s.id) return;
        if (state.seq < this.s.seq) return;
        const before = this.s;
        this.s = state;
        this.receivedAt = Date.now();
        if (this.pending && state.moves.length > this.pending.ply) this.pending = null;
        const c = this.view.controller;
        if (!this.catchUp(state)) return this.rebuild(state);
        if (before.status !== state.status || before.names.join() !== state.names.join()) this.syncRecord();
        this.view.render();
        if (state.status === "finished" && c.game.winner === null) this.endGame(state);
    }

    // Play any moves the server has that the board doesn't. False if the board holds a move the server doesn't (a
    // move the server refused): the caller rebuilds from the server's line.
    catchUp(state) {
        const c = this.view.controller, have = c.recorder?.rec?.moves || [];
        for (let i = 0; i < Math.min(have.length, state.moves.length); i++) {
            if (JSON.stringify(have[i].move) !== JSON.stringify(state.moves[i])) return false;
        }
        // Your own move is on the board a moment before the server confirms it.
        const waiting = this.pending && have.length === state.moves.length + 1 && state.moves.length === this.pending.ply;
        if (have.length > state.moves.length && !waiting) return false;
        for (let i = have.length; i < state.moves.length; i++) c.doMove(state.moves[i], null, true);
        if (state.status === "finished" && c.game.winner === null) this.endGame(state);
        return true;
    }

    rebuild(state) {
        const rec = this.view.controller.recorder?.rec;
        if (rec) this.dropRecord(rec);
        const keep = this.s;
        this.open(keep);
    }

    // Time ran out or someone resigned: the game ends where it stands.
    endGame(state) {
        const c = this.view.controller;
        if (!c.game || c.game.winner !== null || state.winner === null) return;
        c.game.winner = c.game.board.pawns[state.winner];
        c.resigned = true;   // closed: no margin, nothing to undo
        c.recorder?.finishOnline(state.winner, this.info());
        this.view.render();
    }

    // ---- state out ----

    // Called by the controller after your move is on the board.
    send(move) {
        const session = this.session;
        if (!this.ownsBoard(session)) return;
        const ply = this.s.moves.length;
        this.pending = {ply, move};
        this.busy = true;
        this.post(ply, move).catch(() => {
            if (this.ownsBoard(session)) this.failures++;
        }).finally(() => this.finishRequest(session));
    }

    async post(ply, move) {
        const session = this.session, id = this.s.id;
        const res = await this.api("move", {id, ply, move});
        if (!this.ownsBoard(session)) return;
        if (res.ok) {
            this.pending = null;
            this.failures = 0;
            this.accept(res.data);
            return;
        }
        if (res.data?.state) {
            this.pending = null;
            this.apply(res.data.state);
            if (this.s) this.note(res.data.error === "illegal move" ? "The server refused that move." : "The board was out of date, so it was refreshed.");
            return;
        }
        if (res.status >= 400 && res.status < 500) {
            this.pending = null;
            const fresh = await this.api("state", {id});
            if (this.ownsBoard(session) && fresh.ok) this.apply(fresh.data);
            return;
        }
        throw new Error("move " + res.status);
    }

    // The reply to your own move: the board already shows it, so only the clocks and the seq are news.
    accept(state) {
        if (!this.ownsBoard(this.session) || state.id !== this.s.id) return;
        this.s = state;
        this.receivedAt = Date.now();
        const c = this.view.controller;
        if (state.moves.length !== (c.recorder?.rec?.moves.length ?? state.moves.length)) return this.apply(state);
        this.syncRecord();
        this.view.render();
        if (state.status === "finished" && c.game.winner === null) this.endGame(state);
    }

    async resign() {
        const session = this.session;
        if (!this.ownsBoard(session) || !this.playing) return;
        try {
            const res = await this.api("resign", {id: this.s.id});
            if (this.ownsBoard(session) && res.ok) this.apply(res.data);
        } catch (e) {
            if (this.ownsBoard(session)) this.note("Couldn't reach the server. Try again when you're back online.");
        }
    }

    async cancel() {
        const id = this.s?.id;
        if (!id) return;
        this.detach();
        try { await this.api("cancel", {id}); } catch (e) { /* the game just stays waiting */ }
    }

    // ---- the link ----

    link() { return location.origin + location.pathname + "?labs=1#online=" + this.s.id; }

    // The Send link button shows in the status line while nobody has joined.
    showInvite() {
        const bar = document.getElementById("online_bar");
        if (!bar) return;
        bar.hidden = !this.isWaiting();
    }

    async sendLink() {
        const url = this.link(), button = document.getElementById("online_send");
        try {
            if (navigator.share) await navigator.share({title: "Quoridor", text: "Play me at Quoridor", url});
            else await navigator.clipboard.writeText(url);
            button.textContent = navigator.share ? "Sent" : "Link copied";
        } catch (e) {
            if (e?.name === "AbortError") return;
            prompt("Copy this link and send it to your friend", url);
        }
        setTimeout(() => { button.textContent = "Send link"; }, 2000);
    }

    // A link in the address (#online=id) opens that game. Returns true if there was one.
    static readLink() {
        const m = /^#online=([a-z0-9]{10})$/.exec(location.hash);
        if (!m) return null;
        history.replaceState(history.state, "", location.pathname + location.search);
        return m[1];
    }

    // ---- New game > Online ----

    async refreshList() {
        const box = document.getElementById("ng_online_games"), list = document.getElementById("ng_online_list");
        if (!box) return;
        let games;
        try {
            const res = await this.api("list");
            games = res.ok ? res.data.games : [];
        } catch (e) { games = []; }
        const open = games.filter(g => g.status === "playing" || g.status === "waiting");
        const mine = g => g.status === "playing" && g.turn === g.seat;
        open.sort((a, b) => mine(b) - mine(a) || b.updated - a.updated);
        list.replaceChildren();
        for (const g of open.slice(0, 6)) {
            const button = document.createElement("button");
            button.type = "button";
            const other = g.names[1 - g.seat];
            const state = g.status === "waiting" ? "Waiting for a friend" : mine(g) ? "Your move" : "Their move";
            button.textContent = (other ? "vs " + other : "Friend link") + " · " + (g.kind === "live" ? g.time : g.time === "1d" ? "1 day" : "3 days") + " · " + state;
            button.classList.toggle("your_turn", mine(g));
            button.onclick = () => this.resume(g.id);
            list.appendChild(button);
        }
        box.hidden = !open.length;
    }

    noteUnsupported() { this.note("This local server does not support online games."); }

    note(text) { View.printNote(text); }
}
