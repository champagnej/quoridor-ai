import {handleOnline} from "../../lib/online.mjs";
// The game-upload server for the live site (GitHub Pages can't take uploads): a Cloudflare Pages Function for
// every /api/* address. See server/wrangler.toml.
// GET /api/ping says games are collected. POST /api/games stores one game record, newest copy wins.
// Public maps (his ask, 2026-12-04: "make my maps public", "i wanna play the maps from my pc on my phone"):
// POST /api/maps replaces one guest's public maps, GET /api/maps lists the newest public maps (no guest ids).
// Nothing is ever deleted (his ask, 2026-12-05: "make sure any map created never gets deleted.. and any game played
// never gets deleted unless the player specifically opts out"). Games are never trimmed, and every version of every
// map a browser sends, public or private, is kept in map_archive. Deleting a map or making it private only takes it
// off the public list. Opting out is "Send my games" in About: the app then sends nothing.
// Limits only refuse new data, never delete old data: 300 KB a game (as harness/serve.py), 100,000 games in all
// (about 5 KB each on 12/5, so about 500 MB, roughly D1's free database size, unchecked), 50,000 archived map versions.
const MAX_BODY = 300000, MAX_GAMES = 100000;
const MAPS_PER_GUEST = 300, MAX_MAP = 20000, MAX_MAPS = 5000, LIST_MAPS = 300, MAX_ARCHIVE = 50000;
const FOUR_SEATS = "json_extract(body, '$.players') IS 4";

function cors(req) {
    const o = req.headers.get("Origin") || "";
    const ok = o === "https://champagnej.github.io" || /^http:\/\/(localhost|127\.0\.0\.1|100\.\d+\.\d+\.\d+)(:\d+)?$/.test(o);
    return {"Access-Control-Allow-Origin": ok ? o : "https://champagnej.github.io",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400", "Vary": "Origin"};
}
const reply = (req, status, obj) => new Response(JSON.stringify(obj), {status, headers: {...cors(req), "Content-Type": "application/json"}});

export async function onRequest(ctx) {
    const req = ctx.request, env = ctx.env;
    const {pathname: path, searchParams} = new URL(req.url);
    const includeFour = searchParams.get("seats") === "4";
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors(req)});
    if (path === "/api/ping") return reply(req, 200, {collectsGames: true, onlineGames: true});
    if (path === "/api/maps") return maps(req, env, includeFour);
    // Online play (labs): friend links, live games with clocks, correspondence games. See lib/online.mjs.
    if (path.startsWith("/api/online/")) {
        // A database error still gets a readable reply with the CORS headers, so the app shows it instead of a network failure.
        try { return await handleOnline(req, env, path.slice("/api/online/".length), (status, obj) => reply(req, status, obj)); }
        catch (e) { return reply(req, 500, {error: "server error"}); }
    }
    // A save link (his ask, 2026-12-05: "People will want their games to be saved like on a server But they may not
    // want to deal with the hassle of making an account"): GET /api/games?guest=<id> gives back that guest's newest
    // 200 records, the maps backup included. The long random guest id is the only key, so the app keeps it private.
    if (path === "/api/games" && req.method === "GET") {
        const guest = searchParams.get("guest") || "";
        if (!/^[a-z0-9]{16,40}$/.test(guest)) return reply(req, 400, {error: "not a guest id"});
        const rows = await env.DB.prepare("SELECT body FROM games WHERE guest = ? ORDER BY id DESC LIMIT 200").bind(guest).all();
        const games = rows.results.map(r => JSON.parse(r.body));
        if (includeFour) return reply(req, 200, {games});
        const compatible = games.filter(g => !String(g.id).startsWith("maps-backup-four"));
        for (const g of compatible) {
            if (g.kind === "maps" && Array.isArray(g.maps)) g.maps = g.maps.filter(item => item?.map?.players !== 4);
        }
        return reply(req, 200, {games: compatible});
    }
    if (path !== "/api/games" || req.method !== "POST") return reply(req, 404, {error: "not found"});

    const text = await req.text();
    if (text.length > MAX_BODY) return reply(req, 413, {error: "game too big"});
    let g;
    try { g = JSON.parse(text); } catch (e) { return reply(req, 400, {error: "not JSON"}); }
    if (!g || typeof g.id !== "string" || !/^[\w-]{10,60}$/.test(g.id) || typeof g.guest !== "string" ||
        !/^[a-z0-9]{16,40}$/.test(g.guest) || !Array.isArray(g.moves) || !Number.isInteger(g.seq)) {
        return reply(req, 400, {error: "not a game"});
    }
    const now = new Date().toISOString();
    const row = [g.seq, String(g.app || "").slice(0, 20), String(g.level || "").slice(0, 20),
        g.result === "human" || g.result === "bot" ? g.result : null, g.moves.length, text, now];

    const old = await env.DB.prepare("SELECT seq FROM games WHERE guest = ? AND id = ?").bind(g.guest, g.id).first();
    if (old) {
        if (g.seq > old.seq) {
            await env.DB.prepare("UPDATE games SET seq = ?, app = ?, level = ?, result = ?, plies = ?, body = ?, received = ? WHERE guest = ? AND id = ?")
                .bind(...row, g.guest, g.id).run();
        }
        return reply(req, 200, {ok: true});
    }
    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM games").first();
    if (total.n >= MAX_GAMES) return reply(req, 507, {error: "full"});
    await env.DB.prepare("INSERT INTO games (seq, app, level, result, plies, body, received, guest, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(...row, g.guest, g.id).run();
    return reply(req, 200, {ok: true});
}

async function maps(req, env, includeFour) {
    if (req.method === "GET") {
        const where = includeFour ? "" : " WHERE NOT (" + FOUR_SEATS + ")";
        const rows = await env.DB.prepare("SELECT body, updated FROM maps" + where + " ORDER BY updated DESC LIMIT ?").bind(LIST_MAPS).all();
        return reply(req, 200, {maps: rows.results.map(r => ({map: JSON.parse(r.body), updated: r.updated}))});
    }
    if (req.method !== "POST") return reply(req, 404, {error: "not found"});
    const text = await req.text();
    if (text.length > MAX_BODY) return reply(req, 413, {error: "too big"});
    let g;
    try { g = JSON.parse(text); } catch (e) { return reply(req, 400, {error: "not JSON"}); }
    if (!g || typeof g.guest !== "string" || !/^[a-z0-9]{16,40}$/.test(g.guest) || !Array.isArray(g.maps) ||
        g.maps.length > MAPS_PER_GUEST) return reply(req, 400, {error: "not a map list"});
    const list = [];
    for (const item of g.maps) {
        const m = item && item.map, body = JSON.stringify(m);
        // A light check only: the app checks each map again with maps.js before it shows one.
        if (!item || typeof item.id !== "string" || !/^[\w-]{1,60}$/.test(item.id) || !m || typeof m !== "object" ||
            typeof m.name !== "string" || m.name.length > 60 || !Number.isInteger(m.size) || body.length > MAX_MAP) {
            return reply(req, 400, {error: "not a map"});
        }
        if (m.players === 4 && !includeFour) return reply(req, 400, {error: "four-seat maps require seats=4"});
        list.push({id: item.id, body, private: item.private === true});
    }
    // Every version of every map is archived first, public or private, so nothing a player made is ever lost.
    // Older apps send only their public maps, with no private flag.
    const now = new Date().toISOString();
    const archived = await env.DB.prepare("SELECT COUNT(*) AS n FROM map_archive").first();
    if (list.length && archived.n < MAX_ARCHIVE) {
        await env.DB.batch(await Promise.all(list.map(async ({id, body, private: hidden}) =>
            env.DB.prepare("INSERT OR IGNORE INTO map_archive (guest, id, hash, body, private, received) VALUES (?, ?, ?, ?, ?, ?)")
                .bind(g.guest, id, await sha256(body), body, hidden ? 1 : 0, now))));
    }
    // A map keeps its time while it stays the same, so the list shows newly changed maps first.
    const old = await env.DB.prepare("SELECT id, body, updated FROM maps WHERE guest = ?").bind(g.guest).all();
    const before = new Map(old.results.map(r => [r.id, r]));
    const shown = list.filter(item => !item.private &&
        (includeFour || !before.has(item.id) || JSON.parse(before.get(item.id).body).players !== 4));
    const untouched = includeFour ? "" : " OR " + FOUR_SEATS;
    const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM maps WHERE guest != ?" + untouched).bind(g.guest).first();
    if (others.n + shown.length > MAX_MAPS) return reply(req, 507, {error: "full"});
    // The public list is replaced as a set. Only this table loses rows, and map_archive above still has them.
    await env.DB.batch([
        env.DB.prepare("DELETE FROM maps WHERE guest = ?" + (includeFour ? "" : " AND NOT (" + FOUR_SEATS + ")")).bind(g.guest),
        ...shown.map(({id, body}) => {
            const was = before.get(id);
            const update = includeFour ? "" : " WHERE NOT (" + FOUR_SEATS + ")";
            return env.DB.prepare("INSERT INTO maps (guest, id, body, updated) VALUES (?, ?, ?, ?)" +
                " ON CONFLICT(guest, id) DO UPDATE SET body = excluded.body, updated = excluded.updated" + update)
                .bind(g.guest, id, body, was && was.body === body ? was.updated : now);
        }),
    ]);
    return reply(req, 200, {ok: true, maps: shown.length});
}

async function sha256(text) {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
