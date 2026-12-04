"use strict";
/*
* maps.js: custom maps (2026-12-03, his ask: "a basic map editor.. i can easily use.. from my phone as well as pc").
*
* A v2 map stores its square board size, permanent fences, barriers, starts (bottom/top), goals and
* starting fence counts (walls.bottom/top). Coordinates are [row, col]. Fences use ["h"|"v", row, col]
* anchors at the top left of their four squares. You play the bottom side. Side 2 rotates the map
* 180 degrees and swaps starts, goals and fence counts. V1 maps use the standard 9x9 board and goal rows.
*
* A map travels in a link (#map=...), so one made on a PC opens on a phone with no server and no sign-in.
*/
(function (root) {

const VERSION = 2, MIN_SIZE = 5, MAX_SIZE = 19;

function defaultGoals(size) {
    return {
        bottom: Array.from({length: size}, (_, c) => [0, c]),
        top: Array.from({length: size}, (_, c) => [size - 1, c]),
    };
}

function defaultWalls(size) {
    return Math.min(20, Math.round(10 * (size - 1) / 8));
}

function defaultStart(side, size) {
    return [side === "bottom" ? size - 1 : 0, Math.floor(size / 2)];
}

function clean(map) {
    const size = map.size ?? 9;
    if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) throw new Error("map: size must be 5 to 19");
    const walls = count => Number.isInteger(count) && count >= 0 && count <= 100 ? count : defaultWalls(size);
    const goals = map.goals ?? defaultGoals(size);
    return {
        v: VERSION,
        name: String(map.name || "My map").slice(0, 40),
        size,
        fences: (map.fences ?? []).map(f => [...f]),
        barriers: (map.barriers ?? []).map(pos => [...pos]),
        goals: {bottom: goals.bottom.map(pos => [...pos]), top: goals.top.map(pos => [...pos])},
        bottom: [...(map.bottom ?? defaultStart("bottom", size))],
        top: [...(map.top ?? defaultStart("top", size))],
        walls: {bottom: walls(map.walls?.bottom), top: walls(map.walls?.top)},
        // Stored only when off: fences can run along barriers unless the map says no (2026-12-03).
        ...(map.barrierFences === false ? {barrierFences: false} : {}),
    };
}

function rotate(map) {
    const m = clean(map), last = m.size - 1;
    const turn = ([r, c]) => [last - r, last - c];
    return {
        ...m,
        fences: m.fences.map(([t, r, c]) => [t, last - 1 - r, last - 1 - c]),
        barriers: m.barriers.map(turn),
        goals: {bottom: m.goals.top.map(turn), top: m.goals.bottom.map(turn)},
        bottom: turn(m.top),
        top: turn(m.bottom),
        walls: {bottom: m.walls.top, top: m.walls.bottom},
    };
}

function resize(map, size) {
    const inside = ([r, c]) => r < size && c < size;
    const goals = defaultGoals(size), walls = {};
    const next = {
        ...map, size, goals, walls,
        fences: map.fences.filter(([, r, c]) => inside([r + 1, c + 1])),
        barriers: map.barriers.filter(inside),
    };
    for (const side of ["bottom", "top"]) {
        const oldGoalRow = side === "bottom" ? 0 : map.size - 1;
        const kept = map.goals[side].filter(inside);
        if (kept.length && !Game.isGoalRow(map.goals[side], map.size, oldGoalRow)) goals[side] = kept;
        // A start still on the old board's default square moves to the new one, so a bigger board doesn't start mid-board.
        const atDefault = String(map[side]) === String(defaultStart(side, map.size));
        next[side] = inside(map[side]) && !atDefault ? map[side] : defaultStart(side, size);
        walls[side] = map.walls[side] === defaultWalls(map.size) ? defaultWalls(size) : map.walls[side];
    }
    return next;
}

// The rules check: null if the map is playable, else what is wrong, in words.
function problem(map) {
    try {
        new Game(true, false, null, map);
        return null;
    } catch (e) {
        return String(e.message || e).replace(/^map: /, "");
    }
}

// Each square or fence slot takes two base-36 digits, in placement order.
function pack(values) {
    return values.map(n => n.toString(36).padStart(2, "0")).join("");
}

function unpack(str, limit) {
    if (typeof str !== "string" || !/^(?:[0-9a-z]{2})*$/.test(str) || str.length > 2 * limit) {
        throw new Error("Invalid map link");
    }
    return (str.match(/../g) || []).map(code => {
        const n = parseInt(code, 36);
        if (n >= limit) throw new Error("Invalid map link");
        return n;
    });
}

// Base64url keeps the link safe in chat and in the address bar.
function encode(map) {
    const m = clean(map), n = m.size, slots = n - 1;
    const index = ([r, c], width) => {
        if (![r, c].every(x => Number.isInteger(x) && x >= 0 && x < width)) {
            throw new Error("map: a coordinate is off the board");
        }
        return r * width + c;
    };
    const square = pos => index(pos, n);
    const fences = m.fences.map(([t, r, c]) => {
        if (t !== "h" && t !== "v") throw new Error("map: invalid fence");
        return index([r, c], slots) + (t === "v" ? slots * slots : 0);
    });
    const json = JSON.stringify([VERSION, m.name, n, pack(fences), pack(m.barriers.map(square)),
        pack(m.goals.bottom.map(square)), pack(m.goals.top.map(square)), square(m.bottom), square(m.top),
        m.walls.bottom, m.walls.top, ...(m.barrierFences === false ? [0] : [])]);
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
    if (Array.isArray(map) && (map.length === 11 || map.length === 12) && map[0] === VERSION) {
        const [, name, size, fences, barriers, bottomGoals, topGoals, bottom, top, bottomWalls, topWalls, barrierFences] = map;
        if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) throw new Error("Invalid map link");
        const area = size * size, slots = size - 1, anchors = slots * slots;
        const square = n => {
            if (!Number.isInteger(n) || n < 0 || n >= area) throw new Error("Invalid map link");
            return [Math.floor(n / size), n % size];
        };
        return clean({
            name, size,
            fences: unpack(fences, 2 * anchors).map(n => {
                const anchor = n % anchors;
                return [n < anchors ? "h" : "v", Math.floor(anchor / slots), anchor % slots];
            }),
            barriers: unpack(barriers, area).map(square),
            goals: {bottom: unpack(bottomGoals, area).map(square), top: unpack(topGoals, area).map(square)},
            bottom: square(bottom), top: square(top),
            walls: {bottom: bottomWalls, top: topWalls},
            barrierFences: barrierFences === 0 ? false : undefined,
        });
    }
    if (!map || map.v !== 1 || !Array.isArray(map.fences) || !Array.isArray(map.bottom) ||
        !Array.isArray(map.top) || !map.walls) throw new Error("Invalid map link");
    return clean({name: map.name, fences: map.fences, bottom: map.bottom, top: map.top, walls: map.walls});
}

function fromHash(hash) {
    if (!hash.startsWith("#map=")) return null;
    const map = decode(hash.slice(5)), reason = problem(map);
    if (reason) throw new Error(reason);
    return map;
}

// Placement order doesn't change a saved map.
function findIdentical(maps, map) {
    const key = m => {
        const normalized = clean(m);
        for (const list of [normalized.fences, normalized.barriers, normalized.goals.bottom, normalized.goals.top]) list.sort();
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
    // A zigzag: one fence line open on the right, one on the left.
    {v: 1, name: "Zigzag", bottom: [8, 4], top: [0, 4], walls: {bottom: 10, top: 10},
        fences: [["h", 4, 0], ["h", 4, 2], ["h", 4, 4], ["h", 2, 3], ["h", 2, 5], ["h", 2, 7]]},
    {v: 2, name: "Corner run", size: 7, bottom: [6, 3], top: [0, 3],
        barriers: [[2, 2], [3, 3], [4, 4]], goals: {bottom: [[0, 0], [0, 6]], top: [[6, 0], [6, 6]]}},
].map(clean);

const api = {VERSION, MIN_SIZE, MAX_SIZE, defaultGoals, resize, rotate, problem, clean, encode, decode, fromHash, findIdentical, SAMPLES};
root.QMaps = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
