// Online play (labs): friend links, live games with clocks, and correspondence games, on the same D1 database as the
// game uploads. Plain request and reply, no sockets: the browsers poll /api/online/state. See docs/online-deploy.md for
// why, and what to change if polling ever gets too heavy.
//
// Every move is checked here with the app's own rules (rules.gen.mjs is src/js/game.js and maps.js as a module).
// Seats are the per-browser guest id the app already keeps. That id also opens a player's saved games, so it is only
// ever read from a request body and never put in a reply or a link: the other player sees a name and a seat, nothing else.
// Nothing is ever deleted: a game that ends, is cancelled or is abandoned keeps its row.
import {Game, QMaps} from "./rules.gen.mjs";

// Live presets "minutes+seconds added per move" (Fischer increment), and correspondence days per move.
export const LIVE = {"3+2": [180, 2], "5+3": [300, 3], "10+5": [600, 5]};
export const CORRESPONDENCE = {"1d": 1, "3d": 3};
// Each side's first move has this long and does not touch the clock (so a slow link or a late tap doesn't cost a minute).
const FIRST_MOVE_MS = 60000;
// Abuse limits (review 12/6): guest ids are chosen by the browser, so the per-guest cap alone can't stop a script.
// A site-wide cap on new games a minute and a lower total keep a loop from filling the database the uploads share.
const MAX_GAMES = 20000, CREATES_PER_MINUTE = 30, MAX_WAITING = 20, MAX_MOVES = 1200, MAX_MAP = 20000, LIST = 40;
const GUEST = /^[a-z0-9]{16,40}$/, GAME_ID = /^[a-z0-9]{10}$/;

// Each side's first move is free of the clock. A head start gives one side extra moves first, so those are free too.
const freePlies = row => 2 + Math.abs(JSON.parse(row.settings).headStart || 0);

const clean = name => String(name || "").replace(/[^\w .-]/g, "").trim().slice(0, 30) || "Guest";

function newId() {
    const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}

// The settings that build the game, as the app builds them: fences are White's and Black's counts.
function checkSettings(raw) {
    if (!raw || typeof raw !== "object") return null;
    const fences = raw.fences ?? null, head = raw.headStart ?? 0;
    const count = n => Number.isInteger(n) && n >= 0 && n <= 100;
    if (fences !== null && !(count(fences.human) && count(fences.bot))) return null;
    if (!Number.isInteger(head) || Math.abs(head) > 4) return null;
    let map = null;
    if (raw.map) {
        if (raw.map.players === 4 || JSON.stringify(raw.map).length > MAX_MAP) return null;
        try { map = QMaps.clean(raw.map); } catch (e) { return null; }
        if (!map || QMaps.problem(map) !== null) return null;
    }
    const settings = {fences: fences && {human: fences.human, bot: fences.bot}, map, headStart: head};
    try { newGame(settings); } catch (e) { return null; }
    return settings;
}

function newGame(s) {
    const fences = s.fences || (s.map && s.map.walls ? {human: s.map.walls.bottom, bot: s.map.walls.top} : null);
    return new Game(true, false, fences, s.map, s.headStart, {type: "local-two"});
}

function shapeOk(move) {
    if (!Array.isArray(move) || move.length !== 3) return false;
    const given = move.filter(part => part !== null);
    return given.length === 1 && Array.isArray(given[0]) && given[0].length === 2 && given[0].every(Number.isInteger);
}

// One row as the browsers see it. Guest ids never leave; the caller's own seat does.
function present(row, guest, now) {
    const seat = row.white === guest ? 0 : row.black === guest ? 1 : null;
    const out = {
        id: row.id, kind: row.kind, time: row.time, status: row.status, seat, now, seq: row.seq,
        names: [row.white_name, row.black_name], settings: JSON.parse(row.settings), moves: JSON.parse(row.moves),
        turn: row.turn, winner: row.winner, reason: row.reason, clocks: null, deadline: row.deadline,
    };
    if (row.kind === "live") {
        out.clocks = [row.clock_w, row.clock_b];
        out.openingDeadline = null;
        if (row.status === "playing") {
            if (out.moves.length < freePlies(row)) out.openingDeadline = row.turn_started + FIRST_MOVE_MS;
            else out.clocks[row.turn] = Math.max(0, out.clocks[row.turn] - (now - row.turn_started));
        }
    }
    return out;
}

const load = (env, id) => env.DB.prepare("SELECT * FROM online_games WHERE id = ?").bind(id).first();

// Ends a game; only works once (the seq guard), so two requests can't both end it.
async function finish(env, row, winner, reason, now) {
    const clocks = reason === "time" && row.kind === "live" && JSON.parse(row.moves).length >= freePlies(row)
        ? [row.turn === 0 ? 0 : row.clock_w, row.turn === 1 ? 0 : row.clock_b] : [row.clock_w, row.clock_b];
    await env.DB.prepare("UPDATE online_games SET status = 'finished', winner = ?, reason = ?, clock_w = ?, clock_b = ?, seq = seq + 1, updated = ? " +
        "WHERE id = ? AND seq = ? AND status = 'playing'").bind(winner, reason, clocks[0], clocks[1], now, row.id, row.seq).run();
    return load(env, row.id);
}

// Time runs out the moment anyone looks (no timer on the server): a player who is over time loses.
async function settle(env, row, now) {
    if (!row || row.status !== "playing") return row;
    let over;
    if (row.kind === "live") {
        const plies = JSON.parse(row.moves).length;
        over = plies < freePlies(row) ? now - row.turn_started > FIRST_MOVE_MS : (row.turn === 0 ? row.clock_w : row.clock_b) - (now - row.turn_started) <= 0;
    } else {
        over = now > row.deadline;
    }
    return over ? finish(env, row, 1 - row.turn, "time", now) : row;
}

const bad = (json, status, error, extra = {}) => json(status, {error, ...extra});

// op is the part after /api/online/. json(status, object) makes the reply (the caller adds the CORS headers).
export async function handleOnline(req, env, op, json, now = Date.now()) {
    if (req.method !== "POST") return bad(json, 405, "use POST");
    const text = await req.text();
    if (text.length > 60000) return bad(json, 413, "too big");
    let body;
    try { body = JSON.parse(text); } catch (e) { return bad(json, 400, "not JSON"); }
    if (!body || typeof body.guest !== "string" || !GUEST.test(body.guest)) return bad(json, 400, "not a guest id");
    const guest = body.guest;
    if (op === "list") return list(env, guest, now, json);
    if (op === "create") return create(env, guest, body, now, json);
    if (typeof body.id !== "string" || !GAME_ID.test(body.id)) return bad(json, 400, "not a game id");
    let row = await load(env, body.id);
    if (!row) return bad(json, 404, "no such game");
    if (op === "join") return join(env, row, guest, body, now, json);
    const mine = row.white === guest || row.black === guest;
    if (!mine) return bad(json, 403, "not your game");
    row = await settle(env, row, now);
    if (op === "state") {
        if (Number.isInteger(body.seq) && body.seq === row.seq) {
            // Nothing new: the answer is short, and the clocks still tick on the browser from the last full state.
            return json(200, {same: true, now, seq: row.seq, status: row.status});
        }
        return json(200, present(row, guest, now));
    }
    if (op === "resign") {
        if (row.status !== "playing") return json(200, present(row, guest, now));
        const seat = row.white === guest ? 0 : 1;
        return json(200, present(await finish(env, row, 1 - seat, "resign", now), guest, now));
    }
    if (op === "cancel") {
        // Only a game nobody joined yet. It stays in the table as cancelled.
        if (row.status === "waiting") {
            await env.DB.prepare("UPDATE online_games SET status = 'cancelled', seq = seq + 1, updated = ? WHERE id = ? AND status = 'waiting'").bind(now, row.id).run();
            row = await load(env, row.id);
        }
        return json(200, present(row, guest, now));
    }
    if (op === "move") return move(env, row, guest, body, now, json);
    return bad(json, 404, "not found");
}

async function create(env, guest, body, now, json) {
    const settings = checkSettings(body.settings);
    if (!settings) return bad(json, 400, "bad board settings");
    const t = typeof body.time === "string" ? body.time : "";
    const live = Object.hasOwn(LIVE, t) && LIVE[t], corr = Object.hasOwn(CORRESPONDENCE, t) && CORRESPONDENCE[t];
    if (!live && !corr) return bad(json, 400, "bad time setting");
    const waiting = await env.DB.prepare("SELECT COUNT(*) AS n FROM online_games WHERE status = 'waiting' AND (white = ? OR black = ?)").bind(guest, guest).first();
    if (waiting.n >= MAX_WAITING) return bad(json, 429, "too many games waiting for a friend");
    // Rows are never deleted, so the largest rowid is the number of games, without reading the whole table.
    const total = await env.DB.prepare("SELECT MAX(rowid) AS n FROM online_games").first();
    if ((total.n || 0) >= MAX_GAMES) return bad(json, 507, "full");
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM online_games WHERE created > ?").bind(now - 60000).first();
    if (recent.n >= CREATES_PER_MINUTE) return bad(json, 429, "busy, try again in a minute");
    const seat = body.seat === 0 || body.seat === 1 ? body.seat : crypto.getRandomValues(new Uint8Array(1))[0] & 1;
    const name = clean(body.name), id = newId();
    await env.DB.prepare("INSERT INTO online_games (id, kind, time, settings, white, black, white_name, black_name, status, moves, clock_w, clock_b, " +
        "turn, turn_started, deadline, winner, reason, seq, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', '[]', ?, ?, 0, NULL, NULL, NULL, NULL, 1, ?, ?)")
        .bind(id, live ? "live" : "corr", body.time, JSON.stringify(settings), seat === 0 ? guest : null, seat === 1 ? guest : null,
            seat === 0 ? name : null, seat === 1 ? name : null, live ? live[0] * 1000 : null, live ? live[0] * 1000 : null, now, now).run();
    return json(200, present(await load(env, id), guest, now));
}

async function join(env, row, guest, body, now, json) {
    if (row.white === guest || row.black === guest) return json(200, present(await settle(env, row, now), guest, now));
    if (row.status !== "waiting") return bad(json, 403, row.status === "cancelled" ? "cancelled" : "full");
    const seat = row.white ? 1 : 0;
    const days = CORRESPONDENCE[row.time];
    const res = await env.DB.prepare("UPDATE online_games SET " + (seat === 0 ? "white = ?, white_name = ?" : "black = ?, black_name = ?") +
        ", status = 'playing', turn = 0, turn_started = ?, deadline = ?, seq = seq + 1, updated = ? WHERE id = ? AND status = 'waiting'")
        .bind(guest, clean(body.name), now, days ? now + days * 86400000 : null, now, row.id).run();
    if (!res.meta || res.meta.changes !== 1) return bad(json, 403, "full");
    return json(200, present(await load(env, row.id), guest, now));
}

async function move(env, row, guest, body, now, json) {
    const seat = row.white === guest ? 0 : 1;
    const state = () => present(row, guest, now);
    if (row.status !== "playing") return bad(json, 409, row.status === "finished" ? "the game is over" : "the game hasn't started", {state: state()});
    const moves = JSON.parse(row.moves);
    if (row.turn !== seat) return bad(json, 409, "not your turn", {state: state()});
    if (body.ply !== moves.length) return bad(json, 409, "out of date", {state: state()});
    if (!shapeOk(body.move)) return bad(json, 400, "not a move");
    if (moves.length >= MAX_MOVES) return bad(json, 400, "too long");
    const game = newGame(JSON.parse(row.settings));
    for (const m of moves) game.doMove(m, false);
    if (game.pawnIndexOfTurn !== seat) return bad(json, 409, "not your turn", {state: state()});
    if (!game.doMove(body.move, true)) return bad(json, 400, "illegal move", {state: state()});
    const next = moves.concat([body.move]);
    const won = game.winner !== null;
    const clocks = [row.clock_w, row.clock_b];
    if (row.kind === "live" && moves.length >= freePlies(row) && !won) {
        const inc = LIVE[row.time][1] * 1000;
        clocks[seat] = clocks[seat] - (now - row.turn_started) + inc;
    }
    const days = CORRESPONDENCE[row.time];
    const res = await env.DB.prepare("UPDATE online_games SET moves = ?, turn = ?, clock_w = ?, clock_b = ?, turn_started = ?, deadline = ?, " +
        "status = ?, winner = ?, reason = ?, seq = seq + 1, updated = ? WHERE id = ? AND seq = ? AND status = 'playing'")
        .bind(JSON.stringify(next), game.pawnIndexOfTurn, clocks[0], clocks[1], now, days ? now + days * 86400000 : null,
            won ? "finished" : "playing", won ? game.winner.index : null, won ? "goal" : null, now, row.id, row.seq).run();
    if (!res.meta || res.meta.changes !== 1) {
        row = await load(env, row.id);
        return bad(json, 409, "out of date", {state: state()});
    }
    row = await load(env, row.id);
    return json(200, present(row, guest, now));
}

async function list(env, guest, now, json) {
    const rows = await env.DB.prepare("SELECT * FROM online_games WHERE white = ? OR black = ? ORDER BY updated DESC LIMIT ?").bind(guest, guest, LIST).all();
    const games = [];
    for (let row of rows.results) {
        row = await settle(env, row, now);
        const s = present(row, guest, now);
        const settings = s.settings;
        games.push({id: s.id, kind: s.kind, time: s.time, status: s.status, seat: s.seat, names: s.names, turn: s.turn,
            winner: s.winner, reason: s.reason, plies: s.moves.length, clocks: s.clocks, deadline: s.deadline,
            map: settings.map ? settings.map.name : null, updated: row.updated});
    }
    return json(200, {now, games});
}
