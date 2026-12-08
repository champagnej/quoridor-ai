"use strict";
// The online server (server/lib/online.mjs) against an in-memory SQLite database that answers like D1.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {DatabaseSync} = require("node:sqlite");
const {build} = require("../server/build-rules.js");

class FakeD1 {
    constructor() {
        this.db = new DatabaseSync(":memory:");
        this.db.exec(fs.readFileSync(path.join(__dirname, "../server/migrations/0001_online.sql"), "utf8"));
    }
    prepare(sql) {
        const stmt = this.db.prepare(sql);
        return {
            bind(...args) { this.args = args; return this; },
            first() { return Promise.resolve(stmt.get(...(this.args || [])) ?? null); },
            all() { return Promise.resolve({results: stmt.all(...(this.args || []))}); },
            run() { const r = stmt.run(...(this.args || [])); return Promise.resolve({meta: {changes: r.changes}}); },
        };
    }
    batch(statements) { return Promise.all(statements.map(statement => statement.run())); }
}

const A = "a".repeat(20), B = "b".repeat(20), C = "c".repeat(20);
let clock = 1_000_000;
async function setup() {
    const {handleOnline} = await import("../server/lib/online.mjs");
    const env = {DB: new FakeD1()};
    // call(op, body, at) answers {status, body}; at sets the server's clock in ms.
    const call = async (op, body, at = clock) => {
        let out;
        const json = (status, obj) => (out = {status, body: JSON.parse(JSON.stringify(obj))});
        const req = {method: "POST", text: async () => JSON.stringify(body)};
        await handleOnline(req, env, op, json, at);
        return out;
    };
    return {env, call};
}
const step = (row, col) => [[row, col], null, null];
const settings = {fences: null, map: null, headStart: 0};

async function startGame(call, time = "5+3", seat = 0, s = settings) {
    const made = await call("create", {guest: A, name: "Ann", time, seat, settings: s});
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const joined = await call("join", {guest: B, name: "Bo", id: made.body.id});
    assert.equal(joined.status, 200);
    return {id: made.body.id, joined: joined.body};
}

test("the generated rules file matches game.js and maps.js", () => {
    const file = fs.readFileSync(path.join(__dirname, "../server/lib/rules.gen.mjs"), "utf8").replace(/\r\n/g, "\n");
    assert.equal(file, build(), "run: node server/build-rules.js");
    // Cloudflare bundles the server, and a require it can't follow fails the deploy (1.0.38's first try).
    assert.doesNotMatch(file, /\brequire\(/);
});

test("a four-player map cannot start a two-seat online game", async () => {
    const {call} = await setup();
    const created = await call("create", {guest: A, time: "5+3", settings: {...settings, map: {players: 4, size: 7}}});
    assert.equal(created.status, 400);
});

async function mapApi(t) {
    const {onRequest} = await import("../server/functions/api/[[route]].js");
    const DB = new FakeD1();
    DB.db.exec(fs.readFileSync(path.join(__dirname, "../server/schema.sql"), "utf8"));
    t.after(() => DB.db.close());
    return async (route, body) => {
        const request = new Request("https://example.test/api/" + route, body
            ? {method: "POST", body: JSON.stringify(body)} : undefined);
        const response = await onRequest({request, env: {DB}});
        assert.equal(response.status, 200);
        return response.json();
    };
}

test("four-seat public maps require opt-in and survive an archived client's publication", async t => {
    const api = await mapApi(t);
    const two = {id: "old", map: {name: "Two", size: 9}};
    const four = {id: "upgraded", map: {name: "Four", size: 9, players: 4}};
    await api("maps?seats=4", {guest: A, maps: [two, four, {...four, id: "private", private: true}]});
    const names = async route => (await api(route)).maps.map(({map}) => map.name).sort();
    assert.deepEqual(await names("maps"), ["Two"]);
    assert.deepEqual(await names("maps?seats=2"), ["Two"]);
    assert.deepEqual(await names("maps?seats=4"), ["Four", "Two"]);
    await api("maps", {guest: A, maps: [two, {...two, id: "upgraded"}]});
    assert.deepEqual(await names("maps?seats=4"), ["Four", "Two"]);
    await api("maps?seats=4", {guest: A, maps: [two]});
    assert.deepEqual(await names("maps?seats=4"), ["Two"]);
});

test("older save links receive only the two-seat part of a mixed map backup", async t => {
    const api = await mapApi(t);
    const two = {id: "two", map: {name: "Two", size: 9}};
    const four = {id: "four", map: {name: "Four", size: 9, players: 4}};
    const backup = {id: "maps-backup", guest: A, seq: 1, kind: "maps", moves: [], maps: [two, four]};
    const separate = {id: "maps-backup-four", guest: A, seq: 1, kind: "maps", moves: [], mapsFour: [four]};
    await api("games", backup);
    await api("games", separate);
    assert.deepEqual((await api("games?guest=" + A)).games, [{...backup, maps: [two]}]);
    assert.deepEqual((await api("games?guest=" + A + "&seats=4")).games, [separate, backup]);
});

test("a friend link: create waits, the friend joins the other seat, names show, guest ids never leave", async () => {
    const {call} = await setup();
    const made = await call("create", {guest: A, name: "Ann", time: "5+3", seat: 1, settings});
    assert.equal(made.body.status, "waiting");
    assert.equal(made.body.seat, 1);
    assert.deepEqual(made.body.names, [null, "Ann"]);
    const joined = await call("join", {guest: B, name: "Bo", id: made.body.id});
    assert.equal(joined.body.status, "playing");
    assert.equal(joined.body.seat, 0);
    assert.deepEqual(joined.body.names, ["Bo", "Ann"]);
    assert.equal(JSON.stringify(joined.body).includes(A) || JSON.stringify(joined.body).includes(B), false);
    assert.equal((await call("join", {guest: C, name: "Cy", id: made.body.id})).status, 403, "a third person can't join");
    assert.equal((await call("state", {guest: C, id: made.body.id})).status, 403, "or watch");
    assert.equal((await call("join", {guest: B, name: "Bo", id: made.body.id})).body.seat, 0, "joining twice is harmless");
});

test("a full live game: moves alternate, the server checks them, the clock adds the increment", async () => {
    const {call} = await setup();
    const {id} = await startGame(call, "5+3", 0);
    const t0 = clock;
    // White (A, seat 0) moves first; Black can't move out of turn.
    assert.equal((await call("move", {guest: B, id, ply: 0, move: step(1, 4)}, t0)).status, 409);
    const first = await call("move", {guest: A, id, ply: 0, move: step(7, 4)}, t0 + 5000);
    assert.equal(first.status, 200);
    assert.equal(first.body.turn, 1);
    assert.deepEqual(first.body.clocks, [300000, 300000], "the first move of each side is free");
    assert.equal((await call("move", {guest: B, id, ply: 1, move: step(1, 4)}, t0 + 8000)).status, 200);
    // Now the clocks run. White takes 10 s and gets 3 s back.
    const third = await call("move", {guest: A, id, ply: 2, move: step(6, 4)}, t0 + 8000 + 10000);
    assert.deepEqual(third.body.clocks, [300000 - 10000 + 3000, 300000]);
    // Black's clock is already ticking when asked.
    const look = await call("state", {guest: A, id}, t0 + 8000 + 10000 + 4000);
    assert.equal(look.body.clocks[1], 296000);
    assert.equal(look.body.moves.length, 3);
});

test("an illegal or out-of-date move is refused and changes nothing", async () => {
    const {call} = await setup();
    const {id} = await startGame(call);
    const jump = await call("move", {guest: A, id, ply: 0, move: step(3, 4)});
    assert.equal(jump.status, 400);
    assert.equal(jump.body.error, "illegal move");
    assert.equal((await call("move", {guest: A, id, ply: 0, move: [null, [0, 0], [0, 0]]})).status, 400, "two parts");
    assert.equal((await call("move", {guest: A, id, ply: 0, move: "x"})).status, 400);
    assert.equal((await call("move", {guest: A, id, ply: 0, move: [[7, 4], null, [1, 1]]})).status, 400);
    assert.equal((await call("move", {guest: A, id, ply: 3, move: step(7, 4)})).status, 409, "wrong ply");
    assert.equal((await call("state", {guest: A, id})).body.moves.length, 0);
    // A fence is fine, a fence on top of it is not.
    assert.equal((await call("move", {guest: A, id, ply: 0, move: [null, [4, 4], null]})).status, 200);
    const same = await call("move", {guest: B, id, ply: 1, move: [null, [4, 4], null]});
    assert.equal(same.status, 400);
});

test("a game that reaches the goal ends and cannot be moved again", async () => {
    const {call} = await setup();
    // A 5x5 board with start rows 2 steps from the goal, built as a map.
    const map = {v: 2, name: "Tiny", size: 5, fences: [], barriers: [], goals: null, bottom: [4, 2], top: [0, 2], walls: {bottom: 3, top: 3}};
    const {QMaps} = await import("../server/lib/rules.gen.mjs");
    const {id} = await startGame(call, "5+3", 0, {fences: null, map: QMaps.clean(map), headStart: 0});
    let ply = 0;
    const play = async (who, m) => (await call("move", {guest: who, id, ply: ply++, move: m}));
    await play(A, step(3, 2));
    await play(B, step(1, 2));
    await play(A, step(2, 2)); // pawns face each other next
    const res = await call("state", {guest: A, id});
    assert.equal(res.body.status, "playing");
    // Black jumps over White's pawn to row 3, White walks to row 1 over Black? Just play it out with the shortest legal steps.
    for (let i = 0; i < 20 && (await call("state", {guest: A, id})).body.status === "playing"; i++) {
        const s = (await call("state", {guest: A, id})).body;
        const who = s.turn === 0 ? A : B, target = s.turn === 0 ? 0 : 4;
        // walk along the center column toward the goal, stepping around the other pawn if needed
        let done = false;
        for (const m of [step(target === 0 ? 0 : 4, 2)]) { if ((await call("move", {guest: who, id, ply: s.moves.length, move: m})).status === 200) done = true; }
        if (!done) {
            const cands = [];
            for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) cands.push(step(r, c));
            for (const m of cands.sort((x, y) => Math.abs(x[0][0] - target) - Math.abs(y[0][0] - target))) {
                if ((await call("move", {guest: who, id, ply: s.moves.length, move: m})).status === 200) break;
            }
        }
    }
    const end = (await call("state", {guest: A, id})).body;
    assert.equal(end.status, "finished");
    assert.equal(end.reason, "goal");
    assert.ok(end.winner === 0 || end.winner === 1);
    assert.equal((await call("move", {guest: end.winner === 0 ? B : A, id, ply: end.moves.length, move: step(2, 2)})).status, 409);
});

test("running out of time loses, and a first move that never comes does too", async () => {
    const {call} = await setup();
    const {id} = await startGame(call, "3+2", 0);
    const t0 = clock;
    assert.equal((await call("state", {guest: A, id}, t0 + 59000)).body.status, "playing");
    const late = await call("state", {guest: B, id}, t0 + 61000);
    assert.equal(late.body.status, "finished");
    assert.equal(late.body.reason, "time");
    assert.equal(late.body.winner, 1, "White never moved, so Black wins");
    // A second game: clocks run after both have moved.
    const second = await startGame(call, "3+2", 0);
    await call("move", {guest: A, id: second.id, ply: 0, move: step(7, 4)}, t0 + 1000);
    await call("move", {guest: B, id: second.id, ply: 1, move: step(1, 4)}, t0 + 2000);
    const mid = await call("state", {guest: A, id: second.id}, t0 + 2000 + 179000);
    assert.equal(mid.body.status, "playing");
    assert.equal(mid.body.clocks[0], 1000);
    // White's move arrives after time ran out: refused, and the game is over on time.
    const flag = await call("move", {guest: A, id: second.id, ply: 2, move: step(6, 4)}, t0 + 2000 + 181000);
    assert.equal(flag.status, 409);
    assert.equal(flag.body.state.status, "finished");
    assert.equal(flag.body.state.reason, "time");
    assert.equal(flag.body.state.winner, 1);
    assert.equal(flag.body.state.clocks[0], 0);
});

test("a correspondence game gives days per move, and a reconnect is just asking again", async () => {
    const {call} = await setup();
    const {id} = await startGame(call, "3d", 0);
    const t0 = clock, day = 86400000;
    const first = await call("move", {guest: A, id, ply: 0, move: step(7, 4)}, t0 + 2 * day);
    assert.equal(first.status, 200, "two days later is fine");
    assert.equal(first.body.clocks, null);
    assert.equal(first.body.deadline, t0 + 5 * day);
    const back = await call("state", {guest: B, id}, t0 + 4 * day);
    assert.equal(back.body.moves.length, 1);
    assert.equal(back.body.status, "playing");
    assert.equal((await call("state", {guest: B, id, seq: back.body.seq}, t0 + 4 * day)).body.same, true);
    const over = await call("state", {guest: A, id}, t0 + 5 * day + 1);
    assert.equal(over.body.status, "finished");
    assert.equal(over.body.reason, "time");
    assert.equal(over.body.winner, 0, "Black ran out of days");
});

test("resign, cancel, the list, and nothing is deleted", async () => {
    const {call, env} = await setup();
    const {id} = await startGame(call);
    const out = await call("resign", {guest: A, id});
    assert.equal(out.body.status, "finished");
    assert.equal(out.body.winner, 1);
    assert.equal(out.body.reason, "resign");
    assert.equal((await call("resign", {guest: B, id})).body.winner, 1, "a second resign changes nothing");
    const waiting = await call("create", {guest: A, name: "Ann", time: "1d", seat: 0, settings});
    assert.equal((await call("cancel", {guest: A, id: waiting.body.id})).body.status, "cancelled");
    assert.equal((await call("join", {guest: C, name: "Cy", id: waiting.body.id})).status, 403);
    const list = await call("list", {guest: A});
    assert.equal(list.body.games.length, 2);
    assert.equal(JSON.stringify(list.body).includes(B), false);
    assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM online_games").get().n, 2);
});

test("bad requests are refused", async () => {
    const {call} = await setup();
    assert.equal((await call("create", {guest: "short", time: "5+3", settings})).status, 400);
    assert.equal((await call("create", {guest: A, time: "7+7", settings})).status, 400);
    assert.equal((await call("create", {guest: A, time: "5+3", settings: {fences: {human: -1, bot: 3}}})).status, 400);
    assert.equal((await call("create", {guest: A, time: "5+3", settings: {map: {name: "x", size: 99}}})).status, 400);
    assert.equal((await call("create", {guest: A, time: "5+3", settings: {headStart: 9}})).status, 400);
    assert.equal((await call("state", {guest: A, id: "nope"})).status, 400);
    assert.equal((await call("state", {guest: A, id: "abcdefghij"})).status, 404);
    for (let i = 0; i < 20; i++) assert.equal((await call("create", {guest: A, time: "1d", settings})).status, 200);
    assert.equal((await call("create", {guest: A, time: "1d", settings})).status, 429, "too many waiting games");
});

test("a custom map game with fences and a head start plays by the same rules", async () => {
    const {call} = await setup();
    const {QMaps} = await import("../server/lib/rules.gen.mjs");
    const map = QMaps.clean({size: 7, width: 5, bottom: [6, 2], top: [0, 2], barriers: [[3, 2]]});
    const {id} = await startGame(call, "10+5", 1, {fences: {human: 4, bot: 6}, map, headStart: 2});
    const s = (await call("state", {guest: A, id})).body;
    assert.equal(s.seat, 1);
    assert.equal(s.settings.map.size, 7);
    assert.deepEqual(s.settings.fences, {human: 4, bot: 6});
    assert.equal((await call("move", {guest: B, id, ply: 0, move: step(5, 2)})).status, 200);
    assert.equal((await call("move", {guest: B, id, ply: 1, move: step(4, 2)})).status, 200, "the head start gives White two moves in a row");
});

test("abuse limits (review 12/6): odd time keys are refused, and a burst of new games from many guest ids is capped", async () => {
    const {call} = await setup();
    for (const time of ["constructor", "__proto__", "toString", 5]) {
        const r = await call("create", {guest: A, name: "Ann", time, seat: 0, settings});
        assert.equal(r.status, 400, `time ${time}`);
    }
    let refused = 0;
    for (let i = 0; i < 40; i++) {
        const guest = "g" + String(i).padStart(19, "0");
        const r = await call("create", {guest, name: "x", time: "5+3", seat: 0, settings}, clock);
        if (r.status === 429) refused++;
    }
    assert.equal(refused, 10, "30 new games a minute site-wide");
    const later = await call("create", {guest: C, name: "x", time: "5+3", seat: 0, settings}, clock + 61000);
    assert.equal(later.status, 200);
});

test("a head start keeps the clocks still until both sides have made their first moves", async () => {
    const {call} = await setup();
    const {id} = await startGame(call, "3+2", 0, {fences: null, map: null, headStart: 1});
    // White has one extra move. White's two moves and Black's first can each take 50 s without losing time.
    let at = clock, ply = 0;
    for (const who of [A, A, B]) {
        at += 50000;
        const s = await call("state", {guest: who, id}, at);
        assert.equal(s.body.status, "playing", `ply ${ply}`);
        assert.equal(s.body.turn, who === A ? 0 : 1, `ply ${ply}`);
        const legal = await firstLegalStep(s.body);
        const r = await call("move", {guest: who, id, ply, move: legal}, at);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        ply++;
    }
    const s = await call("state", {guest: A, id}, at);
    assert.deepEqual(s.body.clocks, [180000, 180000]);
});

// The first of the four steps from the mover's pawn that the game rules allow.
async function firstLegalStep(state) {
    const {Game} = await import("../server/lib/rules.gen.mjs");
    const s = state.settings;
    const g = new Game(true, false, s.fences, s.map, s.headStart, {type: "local-two"});
    for (const m of state.moves) g.doMove(m, false);
    const pawn = g.board.pawns[g.pawnIndexOfTurn];
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const m = step(pawn.position.row + dr, pawn.position.col + dc);
        const t = new Game(true, false, s.fences, s.map, s.headStart, {type: "local-two"});
        for (const x of state.moves) t.doMove(x, false);
        if (t.doMove(m, true)) return m;
    }
    throw new Error("no step");
}
