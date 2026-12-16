"use strict";

/*
* recorder.js: records each game played in the browser, so losses can be replayed and studied.
*
* Every move is saved as it happens (an abandoned game still counts): the line of play
* that stands after undos, how many undos there were, and for bot moves the bot's own
* estimate of its winning chances. Games are kept in this browser's localStorage, and also
* sent to a server that says it collects them (GET <server>/ping):
*   - the page's own server first (harness/serve.py, games/ on this computer);
*   - otherwise, as on GitHub Pages, the game-upload server on Cloudflare (server/, his ask 2026-12-01), unless
*     the player turned "Send my games" off in About. Each browser gets a random guest id, so one player's games
*     stay together. harness/pull-games.js brings those games down to games/remote/.
*/
const APP_VERSION = "1.0.52";  // keep in step with CACHE_NAME in sw.js; level caps can change between versions
// The app version where the bot code last changed, saved with each game so tuning knows which games a bot played
// (his ask, 2026-12-04). tests/bot-version.test.js fails when the bot files change and this does not.
const BOT_VERSION = "1.0.44";

const REMOTE_GAMES = "https://quoridor-games.pages.dev/api/";

class GameRecorder {
    constructor() {
        this.rec = null;
        this.upload = false;
        this.base = "api/";
        const ping = base => fetch(base + "ping", {cache: "no-store"}).then(r => r.ok ? r.json() : null)
            .then(j => !!(j && j.collectsGames)).catch(() => false);
        try {
            ping("api/").then(local => {
                if (local) return true;
                if (!GameRecorder.sharing() || location.protocol === "file:") return false;
                this.base = REMOTE_GAMES;
                return ping(REMOTE_GAMES);
            }).then(async ok => {
                this.upload = ok;
                if (!ok) return;
                await this.sync();  // the other device's data first, so what goes up includes it
                this.flushAll();
            });
        } catch (e) { /* no fetch: local only */ }
        // Coming back to the tab picks up what the other device did meanwhile.
        if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", () => {
            if (!document.hidden) this.sync();
        });
    }

    // Linked devices share one guest id (the sync link) and pull each other's tries, games and maps.
    static linked() {
        try { return localStorage.getItem("quoridorSync") === "1"; } catch (e) { return false; }
    }

    static setLinked() {
        try { localStorage.setItem("quoridorSync", "1"); } catch (e) { /* storage blocked */ }
    }

    async sync() {
        if (!this.upload || !GameRecorder.linked() || !GameRecorder.sharing() || this.syncing) return;
        if (Date.now() - (this.syncedAt || 0) < 20000) return;
        this.syncing = true;
        try {
            const r = await fetch(this.base + "games?guest=" + GameRecorder.guest() + "&seats=4", {cache: "no-store"});
            if (r.ok) {
                GameRecorder.mergeRecords((await r.json()).games, this.rec?.id);
                this.syncedAt = Date.now();
            }
        } catch (e) { /* offline: the next visit tries again */ }
        this.syncing = false;
    }

    static finished(g) { return !!(g.result || g.resigned || g.aborted); }

    // Records from the server join this device's. Only finished games cross: a game still being played belongs to its
    // device, or one device's stale copy would replace the other's moves and result.
    static mergeRecords(records, playing = null) {
        const all = GameRecorder.savedGames(), maps = [], gone = [], attempts = [];
        let changed = false;
        for (const g of records || []) {
            if (!g) continue;
            if (g.kind === "maps") { maps.push(...g.maps || [], ...g.mapsFour || []); gone.push(...g.gone || []); continue; }
            if (g.kind === "tactics") { attempts.push(...g.attempts || []); continue; }
            if (typeof g.id !== "string" || !Array.isArray(g.moves) || g.id === playing || !GameRecorder.finished(g)) continue;
            const mine = all[g.id];
            if (mine && GameRecorder.finished(mine) && (mine.seq || 0) >= (g.seq || 0)) continue;
            // synced marks another device's game, so a reload still resumes this device's own.
            all[g.id] = Object.assign({}, g, {guest: undefined, player: undefined, received: undefined, sent: true,
                synced: mine ? mine.synced : true});
            changed = true;
        }
        if (changed && !GameRecorder.writeGames(all)) throw new Error("storage full");
        GameRecorder.mergeMaps(maps, gone);
        GameRecorder.mergeTactics(attempts);
    }

    // A random id for this browser, made on first use, so one player's games stay together without a sign-in.
    static guest() {
        try {
            let g = localStorage.getItem("quoridorGuest");
            if (!g || !/^[a-z0-9]{16,40}$/.test(g)) {
                g = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");
                localStorage.setItem("quoridorGuest", g);
            }
            return g;
        } catch (e) { return "nostorage0000000"; }
    }

    // Stays with this browser even when a save link changes the guest id.
    static device() {
        try {
            let d = localStorage.getItem("quoridorDevice");
            if (!d) localStorage.setItem("quoridorDevice", d = Math.random().toString(36).slice(2, 10));
            return d;
        } catch (e) { return null; }
    }

    // A tester link, ?from=alex (his ask, 2026-12-05: "send the link to a couple people and have them test out a few
    // games/maps... so i want to make sure i can get their games/results"). The name stays in this browser and goes
    // with every game and the maps backup as player, so harness/players.js can tell testers apart. A later link with
    // another name replaces it. The address loses ?from= once it is read.
    static readTesterLink() {
        try {
            const url = new URL(location.href), name = url.searchParams.get("from");
            if (name === null) return;
            const clean = GameRecorder.cleanName(name);
            if (clean) localStorage.setItem("quoridorName", clean);
            url.searchParams.delete("from");
            history.replaceState(history.state, "", url.pathname + url.search + url.hash);
        } catch (e) { /* storage or history blocked */ }
    }

    static cleanName(name) {
        return String(name).replace(/[^\w .-]/g, "").trim().slice(0, 30);
    }

    // The name typed in About > Settings; an empty one goes back to no name.
    static setPlayer(name) {
        const clean = GameRecorder.cleanName(name);
        try {
            if (clean) localStorage.setItem("quoridorName", clean);
            else localStorage.removeItem("quoridorName");
        } catch (e) { /* storage blocked */ }
        return clean;
    }

    static player() {
        try { return localStorage.getItem("quoridorName") || null; } catch (e) { return null; }
    }

    // A save link, ?save=<guest id> (his ask, 2026-12-05: "People will want their games to be saved like on a server
    // But they may not want to deal with the hassle of making an account"). The guest id is the key. Opening the link
    // on another device makes it the same player and brings that player's games and maps down from the server. This
    // device's own games stay, and get sent again under the shared id, so the server ends up with both devices' games.
    static saveLink() {
        return location.origin + location.pathname + "?save=" + GameRecorder.guest();
    }

    // Resolves true when it changed this device's player, so the page reloads to show it.
    static async readSaveLink() {
        let url, id;
        try { url = new URL(location.href); id = url.searchParams.get("save"); } catch (e) { return false; }
        if (id === null) return false;
        if (id === GameRecorder.guest()) GameRecorder.setLinked();
        url.searchParams.delete("save");
        history.replaceState(history.state, "", url.pathname + url.search + url.hash);
        if (!/^[a-z0-9]{16,40}$/.test(id) || id === GameRecorder.guest()) return false;
        if (!GameRecorder.sharing()) {
            alert("To sync, turn on \"Send my games\" in More > Settings, then open the link again.");
            return false;
        }
        if (!confirm("Sync this device? Your tactics, games and maps from both will show here and stay in step.")) return false;
        let data;
        try {
            const r = await fetch(REMOTE_GAMES + "games?guest=" + id + "&seats=4", {cache: "no-store"});
            if (!r.ok) throw new Error(r.status);
            data = await r.json();
        } catch (e) {
            alert("The save couldn't be loaded. Check your connection and open the link again.");
            return false;
        }
        try {
            const all = GameRecorder.savedGames();
            for (const key of Object.keys(all)) all[key].sent = false;  // sent again under the shared id
            if (!GameRecorder.writeGames(all)) throw new Error("storage full");
            const was = GameRecorder.guest();
            localStorage.setItem("quoridorGuest", id);  // first, so the merged maps publish under the shared id
            localStorage.removeItem("quoridorMapsPublished");
            localStorage.removeItem("quoridorMapsPublishedFour");
            GameRecorder.setLinked();
            // This device's own public maps come down, or each would be listed twice.
            if (GameRecorder.sharing() && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
                await fetch(REMOTE_GAMES + "maps?seats=4", {method: "POST", headers: {"Content-Type": "application/json"},  // seats=4: four-seat ones too
                    body: JSON.stringify({guest: was, maps: []})}).catch(() => {});
            }
            GameRecorder.mergeRecords(data.games);
            GameRecorder.view()?.mapEditor?.persist();
        } catch (e) {
            alert("The save couldn't be stored on this device.");
            return false;
        }
        return true;
    }

    // The page's view; `controller` is a page-level let, so it is not on window.
    static view() {
        return typeof controller !== "undefined" ? controller?.view : null;
    }

    // Maps from the other device join this one's. The map editor holds the list in memory, so it does the merge.
    static mergeMaps(maps, gone = []) {
        if (maps.length || gone.length) GameRecorder.view()?.mapEditor?.merge(maps, gone);
    }

    // Tactics attempts from the other device join this device's attempts without deleting any.
    static mergeTactics(attempts) {
        if (!Array.isArray(attempts) || !attempts.length || typeof QTactics === "undefined") return;
        const stored = QTactics.loadProgress(localStorage.getItem(QTactics.STORAGE_KEY));
        stored.attempts = QTactics.mergeAttempts(stored.attempts, attempts);
        localStorage.setItem(QTactics.STORAGE_KEY, JSON.stringify(stored));
        GameRecorder.view()?.tactics?.refresh();
    }

    static mapStore(four = false) {
        const stored = JSON.parse(localStorage.getItem(four ? "quoridorMapsFour" : "quoridorMaps") || "{}");
        return {...stored, saved: Array.isArray(stored?.saved) ? stored.saved : []};
    }

    static writeMapStore(four, stored) {
        localStorage.setItem(four ? "quoridorMapsFour" : "quoridorMaps", JSON.stringify(stored));
    }

    // "Send my games" in About: on unless the player turned it off.
    static sharing() {
        try { return localStorage.getItem("quoridorShareGames") !== "0"; } catch (e) { return true; }
    }

    static setSharing(on) {
        try { localStorage.setItem("quoridorShareGames", on ? "1" : "0"); } catch (e) { /* storage blocked */ }
    }

    static isOdds(record) {
        return !!(record.fences || record.map || record.headStart);
    }

    static canRate(record) {
        return !GameRecorder.isLocal(record) && !GameRecorder.isOdds(record) && !record.switches?.length;
    }

    start(level, humanFirst, levelName, fences, map = null, side = 1, headStart = 0, options = {}) {
        const now = new Date();
        const type = options.type ?? "bot", local = type !== "bot";
        this.rec = {
            id: now.toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 6),
            started: now.toISOString(), updated: now.toISOString(),
            type, level: local ? null : String(level), levelName: local ? null : levelName || null,
            app: APP_VERSION, bot: local ? null : BOT_VERSION, humanFirst: !!humanFirst,
            flipEachTurn: !!options.flipEachTurn,
            online: options.online || null,  // a friend game (labs): {id, kind, time, seat, names, reason}
            ...(options.fourBots && {fourBots: options.fourBots}),
            // Odds game: starting fences when not 10 each (100 = unlimited). Left out of level ratings and margins.
            // Map games always keep them, since a map can start with other counts.
            fences: fences && (map || fences.human !== 10 || fences.bot !== 10) ? {human: fences.human, bot: fences.bot} : null,
            map: map ? {map: QMaps.clean(map), side} : null,
            headStart,
            moves: [],     // line of play: {by: "human"|"bot"|"player1".. "player4", move, stats?}
            trash: [],     // undone moves, for redo
            branches: [],  // every line he undid: {at: ply it branched from, moves: [...]}
            undos: 0, redos: 0,
            seq: 0,        // bumped on every save, so the server keeps the newest copy
            result: null,  // winning side once the game ends
            rating: null,  // {value: 1 too easy .. 3 right .. 5 too hard for its level, at, plies, result}
            ua: navigator.userAgent.slice(0, 120),
            speed: self.QDeviceRate || null,  // searches a second from the page's speed check (view.js)
        };
        this.save();
    }

    // Continue a saved game: later moves land in the same record. Its undone lines are kept in branches.
    resume(record) {
        this.rec = Object.assign({}, record, {trash: []});
        if (record.map?.map) this.rec.map = {...record.map, map: QMaps.clean(record.map.map)};
        delete this.rec.sent;
        this.save();
    }

    // Chronological snapshots, even when undo takes us back to an earlier ply.
    // Keep the original level, humanFirst and map.side intact for older readers.
    recordSwitch(level, levelName, side) {
        if (!this.rec) return;
        (this.rec.switches ??= []).push({ply: this.rec.moves.length, level: String(level), levelName, side});
        this.rec.rating = null;
        this.save();
    }

    move(by, move, stats, winnerIndex, humanIndex, margin, draw = false) {
        if (!this.rec) return;
        const m = {by, move};
        if (stats) m.stats = stats;
        this.rec.moves.push(m);
        this.rec.trash = [];
        if (draw) this.rec.result = "draw";
        else if (winnerIndex !== null && winnerIndex !== undefined) {
            this.rec.result = GameRecorder.isLocal(this.rec) ? "player" + (winnerIndex + 1)
                : winnerIndex === humanIndex ? "human" : "bot";
            this.rec.margin = margin;  // steps the loser still needed when the game ended
        }
        this.save();
    }

    static isLocal(record) { return !!record.type?.startsWith("local-"); }

    static requiresLabs(record) {
        const seats = record.fourBots?.seats;
        return !!record.online || !!record.switches?.length || record.level === "perfect" || record.type === "local-two" || record.map?.map?.players === 4
            || Array.isArray(seats) && seats.length !== 2;
    }

    static canOpen(record, labs) { return labs || !GameRecorder.requiresLabs(record); }

    // Keep the newest unfinished game with moves in each set, since switching Labs can change which games are shown.
    // Older unfinished games are closed as aborted.

    static closeStale(labs = true) {
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            const eligible = Object.values(all).filter(r => !r.synced && GameRecorder.canOpen(r, labs))
                .sort((a, b) => String(b.started).localeCompare(String(a.started)));
            const newestPublic = eligible.find(r => !GameRecorder.requiresLabs(r));
            const newestLabs = eligible.find(r => GameRecorder.requiresLabs(r));
            let n = 0;
            for (const r of eligible) {
                if (r.result || r.resigned || r.aborted || r.online) continue;  // an online game goes on until the server ends it
                if ((r === newestPublic || r === newestLabs) && (r.moves?.length || r.switches?.length)) continue;
                Object.assign(r, {aborted: true, autoClosed: true, sent: false, updated: new Date().toISOString(), seq: (r.seq || 0) + 1});
                n++;
            }
            if (n) localStorage.setItem("quoridorGames", JSON.stringify(all));
            return n;
        } catch (e) { return 0; }
    }

    // You aborted a game started by mistake (his ask, 2026-12-05). It counts for nobody: result stays null, so level
    // ratings, margins and Challenge the bot leave it out, and the list shows it as Aborted.
    abort() {
        if (!this.rec) return;
        this.rec.result = null;
        this.rec.aborted = true;
        this.save();
    }

    // An online game ended without a winning move: someone ran out of time or resigned. winnerIndex is 0 or 1.
    finishOnline(winnerIndex, online) {
        if (!this.rec) return;
        this.rec.result = "player" + (winnerIndex + 1);
        this.rec.online = online;
        this.save();
    }

    // You resigned: the bot wins, with no margin since the race never finished.
    resign() {
        if (!this.rec) return;
        this.rec.result = "bot";
        this.rec.resigned = true;
        this.save();
    }

    // The bot offered to give up ({offeredAt: ply}), and your answer ({answer: "accepted" | "declined"}).
    // resigned stays yours alone.
    giveUp(part) {
        if (!this.rec) return;
        this.rec.giveUp = Object.assign({}, this.rec.giveUp, part);
        this.save();
    }

    // You accepted: the bot resigned and you win. It is a normal win, with no margin since the race never finished.
    botResign() {
        if (!this.rec) return;
        this.rec.result = "human";
        this.rec.botResigned = true;
        this.giveUp({answer: "accepted"});
    }

    // His answer to "how did this level feel for its level?" (1 too easy, 3 right, 5 too hard).
    rate(value) {
        if (!this.rec || !GameRecorder.canRate(this.rec)) return;
        this.rec.rating = {value, at: new Date().toISOString(), plies: this.rec.moves.length, result: this.rec.result};
        this.save();
    }

    // Undo/redo mirror the controller's game-state stacks: keep the line equal to the board.
    // result: the game's result at this point ("human" | "bot" | null), so a redo to the end keeps it.
    setLength(n, result) {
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
        if (result !== undefined) this.rec.result = result;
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
            GameRecorder.writeGames(all);
        } catch (e) { /* storage full or blocked: keep going */ }
        if (this.upload && (this.base === "api/" || GameRecorder.sharing())) this.send(r);
    }

    send(r) {
        const {id, seq, updated} = r;
        const guest = GameRecorder.guest();
        const body = JSON.stringify(Object.assign({}, r, {trash: undefined, sent: undefined, guest,
            player: GameRecorder.player() || undefined}));
        fetch(this.base + "games", {method: "POST", headers: {"Content-Type": "application/json"}, body})
            .then(res => { if (res.ok && GameRecorder.guest() === guest) this.markSent(id, seq, updated); })
            .catch(() => {});
    }

    markSent(id, seq, updated) {
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            const saved = all[id];
            if (saved && saved.seq === seq && saved.updated === updated) {
                saved.sent = true;
                localStorage.setItem("quoridorGames", JSON.stringify(all));
            }
        } catch (e) { /* ignore */ }
    }

    static writeGames(all) {
        const write = () => {
            try {
                localStorage.setItem("quoridorGames", JSON.stringify(all));
                return true;
            } catch (e) {
                if (e.name !== "QuotaExceededError") throw e;
                return false;
            }
        };
        if (write()) return true;
        const uploaded = Object.keys(all).sort()
            .filter(id => all[id].sent === true)
            .sort((a, b) => (all[a].started || "").localeCompare(all[b].started || ""));
        // A failed setItem leaves the stored collection intact. Only commit evictions with a successful save.
        for (const id of uploaded) {
            delete all[id];
            if (write()) return true;
        }
        return false;
    }

    // A backup copy of the saved maps, stored like a game under a fixed id so the newest copy wins
    // (his ask, 2026-12-03: "make sure my maps don't get deleted"). harness/pull-games.js writes it to games/maps/.
    // Four-seat maps go in their own record ("maps-backup-four-<device>", field mapsFour), so older versions of the
    // app, which only read the maps field, never see a map they can't open. The server also hides that record from them.
    backupMaps() {
        if (!this.upload || (this.base !== "api/" && !GameRecorder.sharing())) return;
        let two, four, gone;
        try {
            two = GameRecorder.mapStore().saved.filter(item => item?.map?.players !== 4);
            four = GameRecorder.mapStore(true).saved.filter(item => item?.map?.players === 4);
            gone = JSON.parse(localStorage.getItem("quoridorMapsGone") || "[]");
        } catch (e) { return; }
        // One record per device, so linked devices don't overwrite each other's.
        const post = (id, fields) => fetch(this.base + "games", {method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({id, kind: "maps", seq: Date.now(), app: APP_VERSION, moves: [], guest: GameRecorder.guest(),
                player: GameRecorder.player() || undefined, ...fields})}).catch(() => {});
        if (two.length || gone.length) post("maps-backup-" + GameRecorder.device(), {maps: two, gone});
        if (four.length) post("maps-backup-four-" + GameRecorder.device(), {mapsFour: four});
    }

    // A backup copy of tactics attempts, stored through POST /api/games (like maps-backup) so no server change is needed.
    backupTactics() {
        if (!this.upload || (this.base !== "api/" && !GameRecorder.sharing()) || typeof QTactics === "undefined") return;
        let attempts;
        try { attempts = QTactics.loadProgress(localStorage.getItem(QTactics.STORAGE_KEY)).attempts; } catch (e) { return; }
        if (!attempts.length) return;
        const records = QTactics.backupRecords(attempts, {
            guest: GameRecorder.guest(),
            device: GameRecorder.device(),
            player: GameRecorder.player() || undefined,
            app: APP_VERSION,
            seq: Date.now()
        });
        for (const rec of records) {
            fetch(this.base + "games", {method: "POST", headers: {"Content-Type": "application/json"},
                body: JSON.stringify(rec)}).catch(() => {});
        }
    }

    // Games played while the server was unreachable get sent once it is back.
    flushAll() {
        this.backupMaps();
        this.backupTactics();
        try {
            const all = JSON.parse(localStorage.getItem("quoridorGames") || "{}");
            for (const id of Object.keys(all)) if (!all[id].sent && all[id].moves.length) this.send(all[id]);
        } catch (e) { /* ignore */ }
    }

    static savedGames() {
        try { return JSON.parse(localStorage.getItem("quoridorGames") || "{}"); } catch (e) { return {}; }
    }

    static describeSaved() {
        const games = Object.values(GameRecorder.savedGames());
        const rated = games.filter(g => g.rating && GameRecorder.canRate(g)).length;
        if (!games.length) return "No games saved yet.";
        return games.length + (games.length === 1 ? " game" : " games") + " saved, " + rated + " rated." +
            GameRecorder.describeMargins(games);
    }

    // How many steps each level wins by on average (his ask, 2026-12-01: a bigger win shows a stronger bot).
    // Counts the bot's finished wins only; a resigned game has no margin.
    static describeMargins(games) {
        const byLevel = {};
        for (const g of games) {
            if (g.result !== "bot" || g.resigned || !GameRecorder.canRate(g) || typeof g.margin !== "number") continue;
            const k = g.levelName || g.level;
            (byLevel[k] = byLevel[k] || []).push(g.margin);
        }
        const parts = Object.keys(byLevel).map(k => {
            const m = byLevel[k], avg = m.reduce((x, y) => x + y, 0) / m.length;
            return k + " by " + avg.toFixed(1) + " steps (" + m.length + (m.length === 1 ? " win)" : " wins)");
        });
        return parts.length ? " On average, the bot beat you: " + parts.join(", ") + "." : "";
    }

    // Download every saved game as one JSON file (harness/tune-levels.js reads it).
    static exportAll() {
        GameRecorder.download("quoridor-games-" + new Date().toISOString().slice(0, 10) + ".json",
            Object.values(GameRecorder.savedGames()));
    }

    // Download one game in the same format, named by its link code (his ask, 2026-12-05: "make it easy to export game
    // by game"). It takes the saved copy when there is one, since that holds every move.
    static exportOne(record) {
        if (!record) return;
        const saved = record.id && GameRecorder.savedGames()[record.id];
        GameRecorder.download("quoridor-game-" + String(record.id || "game").split("-").pop() + ".json", [saved || record]);
    }

    static download(name, games) {
        games = games.map(g => Object.assign({}, g, {trash: undefined}));
        const body = JSON.stringify({exported: new Date().toISOString(), app: APP_VERSION, games}, null, 1);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([body], {type: "application/json"}));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
}
