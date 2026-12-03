"use strict";
/*
* maps.js: custom maps (2026-12-03, his ask: "a basic map editor.. i can easily use.. from my phone as well as pc").
*
* A map is {v: 1, name, fences: [["h"|"v", row, col], ...], bottom: [row, col], top: [row, col],
* walls: {bottom, top}}. Fences use game.js anchors: a horizontal fence at (r, c) lies between rows r and r + 1 over
* columns c and c + 1, a vertical one between columns c and c + 1 over rows r and r + 1. Map fences are permanent and
* belong to nobody. You always play from the bottom, the side heading to row 0. Side 2 turns the map around (180
* degrees), so you can play both sides of a lopsided map. walls is each side's starting fences, as defaults for the
* new-game card's pickers.
*
* A map travels in a link (#map=...), so one made on a PC opens on a phone with no server and no sign-in.
*/
(function (root) {

const VERSION = 1;

// The same map seen from the other side: every square (r, c) becomes (8 - r, 8 - c).
function rotate(map) {
    return Object.assign({}, map, {
        fences: (map.fences || []).map(([t, r, c]) => [t, 7 - r, 7 - c]),
        bottom: [8 - map.top[0], 8 - map.top[1]],
        top: [8 - map.bottom[0], 8 - map.bottom[1]],
        walls: map.walls ? {bottom: map.walls.top, top: map.walls.bottom} : undefined,
    });
}

// The rules check: null if the map is playable, else what is wrong, in words. Uses game.js's own checks.
function problem(map) {
    try {
        new Game(true, false, null, map);
        return null;
    } catch (e) {
        return String(e.message || e).replace(/^map: /, "");
    }
}

function clean(map) {
    const n = (x, lo, hi, d) => (Number.isInteger(x) && x >= lo && x <= hi ? x : d);
    return {
        v: VERSION,
        name: String(map.name || "My map").slice(0, 40),
        fences: (map.fences || []).filter(f => Array.isArray(f) && (f[0] === "h" || f[0] === "v"))
            .map(([t, r, c]) => [t, r | 0, c | 0]).slice(0, 64),
        bottom: [n(map.bottom && map.bottom[0], 0, 8, 8), n(map.bottom && map.bottom[1], 0, 8, 4)],
        top: [n(map.top && map.top[0], 0, 8, 0), n(map.top && map.top[1], 0, 8, 4)],
        walls: {bottom: n(map.walls && map.walls.bottom, 0, 100, 10), top: n(map.walls && map.walls.top, 0, 100, 10)},
    };
}

// Base64url of the JSON, so the link survives chat apps and the address bar.
function encode(map) {
    const json = JSON.stringify(clean(map));
    const b64 = typeof btoa === "function"
        ? btoa(unescape(encodeURIComponent(json)))
        : Buffer.from(json, "utf8").toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decode(text) {
    const b64 = String(text).replace(/-/g, "+").replace(/_/g, "/");
    const json = typeof atob === "function"
        ? decodeURIComponent(escape(atob(b64)))
        : Buffer.from(b64, "base64").toString("utf8");
    const map = JSON.parse(json);
    if (!map || map.v !== VERSION || !Array.isArray(map.fences) || !Array.isArray(map.bottom) ||
        !Array.isArray(map.top) || !map.walls) throw new Error("Invalid map link");
    return clean(map);
}

function fromHash(hash) {
    if (!hash.startsWith("#map=")) return null;
    const map = decode(hash.slice(5)), reason = problem(map);
    if (reason) throw new Error(reason);
    return map;
}

// The order the fences were placed in doesn't change a saved map.
function findIdentical(maps, map) {
    const key = m => {
        const normalized = clean(m);
        normalized.fences.sort();
        return JSON.stringify(normalized);
    };
    const wanted = key(map);
    return maps.findIndex(m => key(m) === wanted);
}

// Starter maps. Each passes problem(); the PoC (harness) measures the bot on these too.
const SAMPLES = [
    // Two lanes, after his 12/01 win: a wall between columns 4 and 5, open only at the top row.
    {v: 1, name: "Two lanes", bottom: [8, 2], top: [0, 6], walls: {bottom: 10, top: 10},
        fences: [["v", 1, 4], ["v", 3, 4], ["v", 5, 4], ["v", 7, 4]]},
    // A box in the middle with gaps; the same from both sides.
    {v: 1, name: "Center box", bottom: [8, 4], top: [0, 4], walls: {bottom: 10, top: 10},
        fences: [["h", 2, 2], ["h", 2, 4], ["h", 5, 3], ["h", 5, 5], ["v", 3, 1], ["v", 4, 6], ["v", 0, 3], ["v", 7, 4]]},
    // A zigzag: one barrier open on the right, one open on the left.
    {v: 1, name: "Zigzag", bottom: [8, 4], top: [0, 4], walls: {bottom: 10, top: 10},
        fences: [["h", 4, 0], ["h", 4, 2], ["h", 4, 4], ["h", 2, 3], ["h", 2, 5], ["h", 2, 7]]},
];

const api = {VERSION, rotate, problem, clean, encode, decode, fromHash, findIdentical, SAMPLES};
root.QMaps = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
