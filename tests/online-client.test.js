"use strict";
// Two browsers playing each other through the online server code (server/lib/online.mjs, in-memory SQLite for D1).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {webcrypto} = require("node:crypto");
const {DatabaseSync} = require("node:sqlite");

function fakeD1() {
    const db = new DatabaseSync(":memory:");
    db.exec(fs.readFileSync(path.join(__dirname, "../server/migrations/0001_online.sql"), "utf8"));
    return {db, prepare(sql) {
        const stmt = db.prepare(sql);
        return {bind(...a) { this.a = a; return this; }, first: async function () { return stmt.get(...(this.a || [])) ?? null; },
            all: async function () { return {results: stmt.all(...(this.a || []))}; },
            run: async function () { return {meta: {changes: stmt.run(...(this.a || [])).changes}}; }};
    }};
}

// One browser: its own storage, its own page. server is shared.
async function browser(server, name, storage = new Map(), now = Date.now) {
    const {handleOnline} = await import("../server/lib/online.mjs");
    const notes = [];
    const context = vm.createContext({
        navigator: {userAgent: "test"}, crypto: webcrypto, TextEncoder, TextDecoder, URLSearchParams, URL, atob, btoa,
        localStorage: {getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k)},
        location: {search: "", origin: "http://x.test", pathname: "/", protocol: "http:", hash: ""},
        document: {getElementById: () => null, visibilityState: "visible"},
        View: {printNote: text => notes.push(text)},
        setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
        fetch: async (url, opts) => {
            if (url.endsWith("ping")) return {ok: true, json: async () => ({collectsGames: true, onlineGames: true})};
            const op = url.split("/online/")[1];
            let out;
            await handleOnline({method: "POST", text: async () => opts.body}, {DB: server}, op, (status, obj) => { out = {status, obj}; }, now());
            return {ok: out.status < 300, status: out.status, json: async () => JSON.parse(JSON.stringify(out.obj))};
        },
    });
    context.self = context;
    for (const file of ["game.js", "game-four.js", "ai.js", "maps.js", "recorder.js", "analysis.js", "controller.js", "online.js"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/js", file), "utf8"), context);
    }
    const {GameRecorder, Controller, OnlineGames} = vm.runInContext("({GameRecorder, Controller, OnlineGames})", context);
    if (name) GameRecorder.setPlayer(name);
    const controller = Object.assign(Object.create(Controller.prototype), {
        worker: null, recorder: new GameRecorder(), online: null, resigned: false, botResigned: false,
        view: null, setNewWorker() { assert.fail("online play created a bot worker"); },
    });
    const box = {classList: {add() {}, remove() {}}};
    const view = {
        controller, labs: true, fences: {human: 10, bot: 10}, mapEditor: {map: null}, headStart: 0, playerStrips: [],
        htmlNewGameBox: box, htmlResultBox: box, htmlAboutBox: box, renders: 0,
        set game(g) { this._game = g; }, get game() { return this._game; },
        render() { this.renders++; },
        startNewGame(first, n, bot, options) {
            const b = options.board;
            controller.startNewGame(true, null, b.fences, b.map, 1, b.headStart, options);
            this.game = controller.game;
        },
        showSavedGame(record) { controller.resumeGame(record); this.game = controller.game; },
        printMessage() {}, adjustProgressBar() {}, gameAborted() {},
    };
    controller.view = view;
    view.online = new OnlineGames(view);
    return {controller, view, online: view.online, GameRecorder, notes, storage, context};
}
const step = (row, col) => [[row, col], null, null];
const plain = v => JSON.parse(JSON.stringify(v));

test("two browsers play a live game: moves cross, Black's board is turned, no win chance or takebacks", async () => {
    const server = fakeD1();
    const ann = await browser(server, "Ann"), bo = await browser(server, "Bo");
    await ann.online.create("5+3");
    assert.equal(ann.online.s.status, "waiting");
    assert.equal(ann.controller.online, ann.online);
    assert.equal(ann.controller.canAbort(), true, "Abort cancels a game nobody joined");
    assert.equal(ann.online.canMove(), false, "no moves until the friend arrives");
    await bo.online.join(ann.online.s.id);
    assert.equal(bo.online.s.status, "playing");
    assert.notEqual(ann.online.s.seat, bo.online.s.seat);
    await ann.online.poll();
    assert.equal(ann.online.s.status, "playing");
    assert.deepEqual(plain(ann.online.s.names.slice().sort()), ["Ann", "Bo"]);
    const [white, black] = ann.online.s.seat === 0 ? [ann, bo] : [bo, ann];
    assert.equal(white.online.canMove(), true);
    assert.equal(black.online.canMove(), false);
    assert.equal(white.controller.canUndo(), false);
    assert.equal(white.controller.canAbort(), false, "no abort once it is on");
    white.controller.doMove(step(7, 4));
    black.controller.doMove(step(1, 4));   // out of turn: ignored
    assert.equal(black.controller.game.pawnIndexOfTurn, 0);
    for (let i = 0; i < 20 && white.online.pending; i++) await new Promise(r => setImmediate(r));
    await black.online.poll();
    assert.equal(black.controller.game.pawnIndexOfTurn, 1, "Black sees White's move");
    assert.equal(black.online.canMove(), true);
    black.controller.doMove(step(1, 4));
    for (let i = 0; i < 20 && black.online.pending; i++) await new Promise(r => setImmediate(r));
    await white.online.poll();
    assert.equal(white.controller.recorder.rec.moves.length, 2);
    assert.deepEqual(plain(white.controller.recorder.rec.moves.map(m => m.by)), ["player1", "player2"]);
    assert.equal(white.controller.recorder.rec.online.id, white.online.s.id);
    assert.deepEqual(plain(white.controller.recorder.rec.online.names.slice().sort()), ["Ann", "Bo"]);
    assert.equal(white.controller.isLocalGame(), true, "the two-human board: no bot, no win chance");
});

test("resigning ends the game for both, and the saved record says who won", async () => {
    const server = fakeD1();
    const ann = await browser(server, "Ann"), bo = await browser(server, "Bo");
    await ann.online.create("3+2");
    await bo.online.join(ann.online.s.id);
    await ann.online.poll();
    await bo.controller.resign();
    assert.equal(bo.controller.game.winner !== null, true);
    await ann.online.poll();
    const w = ann.controller.game.winner;
    assert.equal(w.index, ann.online.s.seat, "the one who didn't resign wins");
    const rec = ann.GameRecorder.savedGames()[ann.controller.recorder.rec.id];
    assert.equal(rec.result, "player" + (w.index + 1));
    assert.equal(rec.online.reason, "resign");
    assert.equal(ann.online.resultMessage(), "You win by resignation!");
    assert.equal(bo.online.resultMessage(), "Ann wins by resignation!");
});

test("a refresh resumes the same game from the saved record and the server", async () => {
    const server = fakeD1();
    const ann = await browser(server, "Ann"), bo = await browser(server, "Bo");
    await ann.online.create("1d");
    await bo.online.join(ann.online.s.id);
    await ann.online.poll();
    const [white, black] = ann.online.s.seat === 0 ? [ann, bo] : [bo, ann];
    white.controller.doMove(step(7, 4));
    for (let i = 0; i < 20 && white.online.pending; i++) await new Promise(r => setImmediate(r));
    const id = white.online.s.id, recordId = white.controller.recorder.rec.id;
    // The page reloads: same storage, a fresh page.
    const again = await browser(server, null, white.storage);
    const saved = Object.values(again.GameRecorder.savedGames()).find(r => r.online?.id === id);
    assert.ok(saved && !saved.result, "the unfinished online game is still saved (not auto-closed)");
    await again.online.resume(saved.online.id);
    assert.equal(again.controller.recorder.rec.id, recordId, "same record");
    assert.equal(again.controller.game.pawnIndexOfTurn, 1);
    assert.equal(again.online.s.seat, white.online.s.seat);
    // Black plays while White is away; White's reopened page catches up.
    await black.online.poll();
    black.controller.doMove(step(1, 4));
    for (let i = 0; i < 20 && black.online.pending; i++) await new Promise(r => setImmediate(r));
    await again.online.poll();
    assert.equal(again.controller.recorder.rec.moves.length, 2);
    assert.equal(again.online.canMove(), true);
});

test("a move the server refuses is taken back by the refresh", async () => {
    const server = fakeD1();
    const ann = await browser(server, "Ann"), bo = await browser(server, "Bo");
    await ann.online.create("3d");
    await bo.online.join(ann.online.s.id);
    await ann.online.poll();
    const [white, black] = ann.online.s.seat === 0 ? [ann, bo] : [bo, ann];
    // Black's side ends the game while White still thinks it is going.
    await black.controller.resign();
    white.controller.doMove(step(7, 4));
    for (let i = 0; i < 20 && white.online.pending; i++) await new Promise(r => setImmediate(r));
    assert.equal(white.controller.game.winner?.index, white.online.s.seat, "White learns the game was over");
    assert.equal(white.online.s.status, "finished");

    const id = white.online.s.id, recordId = white.controller.recorder.rec.id;
    const records = () => Object.values(white.GameRecorder.savedGames()).filter(r => r.online?.id === id);
    assert.equal(records().length, 2);
    assert.equal(records().filter(r => r.aborted).length, 1);
    await white.online.join(id);
    await white.online.join(id);
    assert.equal(white.controller.recorder.rec.id, recordId);
    assert.equal(records().length, 2);
});

for (const change of ["move", "resign"]) {
    test(`a pending online poll cannot apply a remote ${change} to a continued local game`, async () => {
        const server = fakeD1();
        const ann = await browser(server, "Ann"), bo = await browser(server, "Bo");
        ann.controller.startNewGame(true, null, null, null, 1, 0, {type: "local-two"});
        ann.controller.doMove(step(7, 4));
        const local = plain(ann.controller.recorder.rec);
        const call = ann.online.api.bind(ann.online);
        ann.online.api = (op, body) => call(op, op === "create" ? {...body, seat: 0} : body);
        await ann.online.create("3d");
        await bo.online.join(ann.online.s.id);
        await ann.online.poll();
        ann.controller.doMove(step(7, 4));
        for (let i = 0; i < 20 && ann.online.pending; i++) await new Promise(r => setImmediate(r));
        if (change === "resign") await bo.online.resign();
        else {
            await bo.online.poll();
            bo.controller.doMove(step(1, 4));
            for (let i = 0; i < 20 && bo.online.pending; i++) await new Promise(r => setImmediate(r));
        }
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        ann.online.api = async (...args) => { const reply = await call(...args); await gate; return reply; };
        const poll = ann.online.poll();
        ann.view.showSavedGame(local);
        release();
        await poll;
        const saved = ann.GameRecorder.savedGames()[local.id];
        assert.deepEqual(plain(saved.moves), local.moves);
        assert.equal(saved.result, local.result);
        assert.equal(saved.online, null);
        assert.equal(ann.online.s, null);
        assert.equal(ann.online.timer, null);
    });
}

test("the client shows the server's opening deadline through a head start and then runs the main clock", async () => {
    const server = fakeD1();
    const now = () => 1_000_000;
    const ann = await browser(server, "Ann", undefined, now), bo = await browser(server, "Bo", undefined, now);
    const call = ann.online.api.bind(ann.online);
    ann.online.api = (op, body) => call(op, op === "create" ? {...body, seat: 0} : body);
    ann.view.headStart = 2;
    await ann.online.create("3+2");
    await bo.online.join(ann.online.s.id);
    await ann.online.poll();
    const offset = ms => {
        const now = ann.online.receivedAt + ms;
        ann.context.Date = class extends Date { static now() { return now; } };
    };
    offset(0);
    assert.equal(ann.online.clockText(0), "1:00 to move");
    assert.equal(ann.online.clockText(1), "3:00");
    ann.context.Date = Date;

    for (const move of [step(7, 4), step(6, 4)]) {
        ann.controller.doMove(move);
        for (let i = 0; i < 20 && ann.online.pending; i++) await new Promise(r => setImmediate(r));
    }
    assert.equal(ann.online.s.turn, 0);
    offset(30000);
    assert.equal(ann.online.remaining(0), 180000);
    assert.equal(ann.online.clockText(0), "0:30 to move");
    ann.context.Date = Date;
    ann.controller.doMove(step(5, 4));
    for (let i = 0; i < 20 && ann.online.pending; i++) await new Promise(r => setImmediate(r));
    await bo.online.poll();
    bo.controller.doMove(step(1, 4));
    for (let i = 0; i < 20 && bo.online.pending; i++) await new Promise(r => setImmediate(r));
    await ann.online.poll();

    offset(30000);
    assert.equal(ann.online.s.openingDeadline, null);
    assert.equal(ann.online.clockText(0), "2:30");
});

test("Online explains when the local server only collects games", async () => {
    const {online, notes, context} = await browser(fakeD1(), "Ann");
    const requests = [];
    context.fetch = async url => {
        requests.push(url);
        return {ok: url === "api/ping", status: url === "api/ping" ? 200 : 404,
            json: async () => ({collectsGames: true})};
    };
    await online.create("3+2");
    await online.join("abcdefghjk");
    assert.deepEqual(requests, ["api/ping"]);
    assert.equal(notes.length, 2);
    assert.ok(notes.every(note => note === "This local server does not support online games."));
});
