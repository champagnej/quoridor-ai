// The game-upload server for the live site (GitHub Pages can't take uploads): a Cloudflare Pages Function for
// every /api/* address. See server/wrangler.toml.
// GET /api/ping says games are collected. POST /api/games stores one game record, newest copy wins.
// Public maps (his ask, 2026-12-04: "make my maps public", "i wanna play the maps from my pc on my phone"):
// POST /api/maps replaces one guest's public maps, GET /api/maps lists the newest public maps (no guest ids).
// Limits keep a hobby game's database small: 300 KB a game (as harness/serve.py), the newest 500 games per guest, 100,000 games in all.
const MAX_BODY = 300000, PER_GUEST = 500, MAX_GAMES = 100000;
const MAPS_PER_GUEST = 100, MAX_MAP = 20000, MAX_MAPS = 5000, LIST_MAPS = 300;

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
    const path = new URL(req.url).pathname;
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors(req)});
    if (path === "/api/ping") return reply(req, 200, {collectsGames: true});
    if (path === "/api/maps") return maps(req, env);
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
    await env.DB.batch([
        env.DB.prepare("INSERT INTO games (seq, app, level, result, plies, body, received, guest, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(...row, g.guest, g.id),
        // Keep each guest's newest PER_GUEST games (game ids start with the start time, so they sort by age).
        env.DB.prepare("DELETE FROM games WHERE guest = ? AND id NOT IN (SELECT id FROM games WHERE guest = ? ORDER BY id DESC LIMIT ?)")
            .bind(g.guest, g.guest, PER_GUEST),
    ]);
    return reply(req, 200, {ok: true});
}

async function maps(req, env) {
    if (req.method === "GET") {
        const rows = await env.DB.prepare("SELECT body, updated FROM maps ORDER BY updated DESC LIMIT ?").bind(LIST_MAPS).all();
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
        list.push({id: item.id, body});
    }
    // A map keeps its time while it stays the same, so the list shows newly changed maps first.
    const old = await env.DB.prepare("SELECT id, body, updated FROM maps WHERE guest = ?").bind(g.guest).all();
    const before = new Map(old.results.map(r => [r.id, r]));
    const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM maps WHERE guest != ?").bind(g.guest).first();
    if (others.n + list.length > MAX_MAPS) return reply(req, 507, {error: "full"});
    const now = new Date().toISOString();
    await env.DB.batch([
        env.DB.prepare("DELETE FROM maps WHERE guest = ?").bind(g.guest),
        ...list.map(({id, body}) => {
            const was = before.get(id);
            return env.DB.prepare("INSERT OR REPLACE INTO maps (guest, id, body, updated) VALUES (?, ?, ?, ?)")
                .bind(g.guest, id, body, was && was.body === body ? was.updated : now);
        }),
    ]);
    return reply(req, 200, {ok: true, maps: list.length});
}
