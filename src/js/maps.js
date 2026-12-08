"use strict";
/*
* maps.js: custom maps (2026-12-03, his ask: "a basic map editor.. i can easily use.. from my phone as well as pc").
*
* A v2 map stores its height (size), width if different, permanent fences, barriers, starts (bottom/top), goals and
* starting fence counts (walls.bottom/top). Coordinates are [row, col]. Fences use ["h"|"v", row, col]
* anchors at the top left of their four squares. You play the bottom side. Side 2 rotates the map
* 180 degrees and swaps starts, goals and fence counts. V1 maps use the standard 9x9 board and goal rows.
*
* A map travels in a link (#map=...), so one made on a PC opens on a phone with no server and no sign-in.
*/
(function (root) {

const VERSION = 2, RECT_LINK_VERSION = 3, FOUR_LINK_VERSION = 4, MIN_SIZE = 5, MAX_SIZE = 19;
const SIZES = [5, 7, 9, 11, 13, 15, 17, 19];  // game mode sizes: odd, so pawns start and the center sits on a square

function defaultGoals(size, width = size) {
    return {
        bottom: Array.from({length: width}, (_, c) => [0, c]),
        top: Array.from({length: width}, (_, c) => [size - 1, c]),
    };
}

function defaultWalls(size, width, players = 2) {
    const perSide = players === 4 ? 5 : 10;
    return Math.min(perSide * 2, Math.round(perSide * (Math.max(size, width) - 1) / 8));
}

function defaultStart(side, size, width) {
    return [side === "bottom" ? size - 1 : 0, Math.floor(width / 2)];
}

function validDimension(n) {
    return Number.isInteger(n) && n >= MIN_SIZE && n <= MAX_SIZE;
}

const refereeFour = () => typeof module !== "undefined" && module.exports ? require("./game-four.js") : FourPlayerGame;
const sameSquare = ([r, c], [rr, cc]) => r === rr && c === cc;

function edgeGoals(goals, barriers) {
    return goals.filter(goal => !barriers.some(barrier => sameSquare(barrier, goal)));
}

function withPlayers(map, players) {
    map = clean(map);
    if ((map.players ?? 2) === players) return map;
    const {size, width = size, barriers} = map;
    if (players === 2) return clean({...map, players: 2});
    const seats = refereeFour().edgeSeats(size, width);
    const next = {...map, players: 4, goals: {...map.goals}, walls: {...map.walls}};
    const occupied = [...barriers, map.bottom, map.top];
    for (const side of ["left", "right"]) {
        const {start, goals} = seats[side];
        // Holes and the existing starts can occupy the new seats' default squares.
        const home = seats[side === "left" ? "right" : "left"].goals;
        const open = edgeGoals(home, occupied);
        next[side] = open.reduce((best, square) => {
            const offset = p => Math.abs(p[0] - start[0]) + Math.abs(p[1] - start[1]);
            return offset(square) < offset(best) ? square : best;
        }, open[0] ?? edgeGoals(goals, occupied)[0] ?? start);
        occupied.push(next[side]);
        next.goals[side] = edgeGoals(goals, [...barriers, next[side]]);
        next.walls[side] = defaultWalls(size, width, 4);
    }
    return clean(next);
}

function clean(map) {
    const size = map.size ?? 9, width = map.width ?? size;
    if (!validDimension(size)) throw new Error("map: size must be 5 to 19");
    if (!validDimension(width)) throw new Error("map: width must be 5 to 19");
    const four = map.players === 4;
    const seats = four ? refereeFour().edgeSeats(size, width) : null;
    const sides = four ? refereeFour().sides : ["bottom", "top"];
    const barriers = (map.barriers ?? []).map(pos => [...pos]);
    const walls = count => Number.isInteger(count) && count >= 0 && count <= 100 ? count : defaultWalls(size, width, four ? 4 : 2);
    const goals = four ? null : defaultGoals(size, width);
    return {
        v: VERSION,
        name: String(map.name || "My map").slice(0, 40),
        size,
        ...(width === size ? {} : {width}),
        fences: (map.fences ?? []).map(f => [...f]),
        barriers,
        ...(four ? {players: 4} : {}),
        goals: Object.fromEntries(sides.map(side => [side, (map.goals?.[side] ??
            (four ? edgeGoals(seats[side].goals, barriers) : goals[side])).map(pos => [...pos])])),
        ...Object.fromEntries(sides.map(side => [side, [...(map[side] ??
            (four ? seats[side].start : defaultStart(side, size, width)))]])),
        walls: Object.fromEntries(sides.map(side => [side, walls(map.walls?.[side])])),
        // Stored only when off: fences can run along barriers unless the map says no (2026-12-03).
        ...(map.barrierFences === false ? {barrierFences: false} : {}),
    };
}

// Escape (his mode, 2026-12-05: "the players start out in the center and need to reach the edge"): every edge square
// is a goal for both. Sizes are even, so the middle is four squares (his call: "it should be even number sizes...
// because there are 4 center squares"), and the pawns start on two diagonal ones: White (bottom) on the lower pair,
// n/2-1, and Black on n/2. 18x18 gives [8,8] and [9,9], like his "bot test 3".
function escapeStarts(n) {
    return [n / 2 - 1, n / 2];
}

// Four-player Escape (2026-12-06): even sizes as in EVEN_SIZES, with the four pawns on the four middle squares in
// clockwise turn order (bottom -> left -> top -> right), each on its named half: [r1, c1], [r1, c0], [r0, c0], [r0, c1].
// Every edge square is a goal for all four seats.
function escapeFourStarts(size, width = size) {
    const [r0, r1] = escapeStarts(size), [c0, c1] = escapeStarts(width);
    return {bottom: [r1, c1], left: [r1, c0], top: [r0, c0], right: [r0, c1]};
}

function escapeMap(width, size = width, players = 2) {
    const edge = [];
    for (let r = 0; r < size; r++) for (let c = 0; c < width; c++)
        if (r === 0 || c === 0 || r === size - 1 || c === width - 1) edge.push([r, c]);
    if (players === 4) {
        const sides = refereeFour().sides, walls = defaultWalls(size, width, 4);
        return clean({
            name: "Escape " + width + "×" + size, players: 4, size, width,
            ...escapeFourStarts(size, width),
            goals: Object.fromEntries(sides.map(side => [side, edge])),
            walls: Object.fromEntries(sides.map(side => [side, walls])),
        });
    }
    const [r0, r1] = escapeStarts(size), [c0, c1] = escapeStarts(width);
    return clean({name: "Escape " + width + "×" + size, size, width, goals: {bottom: edge, top: edge},
        bottom: [r0, c0], top: [r1, c1], walls: {bottom: 100, top: 100}});
}

function fourModeMap(key, width, size = width, walls = null) {
    const sides = refereeFour().sides;
    const count = walls ?? defaultWalls(size, width, 4);
    const allWalls = Object.fromEntries(sides.map(side => [side, count]));
    const dim = width + "×" + size;
    if (key === "standard") {
        return width === 9 && size === 9 && count === 5 ? null
            : clean({name: "Standard " + dim, players: 4, size, width, walls: allWalls});
    }
    if (key === "escape") return clean({...escapeMap(width, size, 4), walls: allWalls});
    const center = [(size - 1) / 2, (width - 1) / 2];
    return clean({
        name: "Control the center " + dim, players: 4, size, width,
        goals: Object.fromEntries(sides.map(side => [side, [center]])),
        walls: allWalls,
    });
}

function rotate(map) {
    const m = clean(map), lastRow = m.size - 1, lastCol = (m.width ?? m.size) - 1;
    const turn = ([r, c]) => [lastRow - r, lastCol - c];
    if (m.players === 4) return clean({...m,
        fences: m.fences.map(([t, r, c]) => [t, lastRow - 1 - r, lastCol - 1 - c]),
        barriers: m.barriers.map(turn),
        goals: Object.fromEntries(refereeFour().sides.map(side => [side, m.goals[side].map(turn)])),
        ...Object.fromEntries(refereeFour().sides.map(side => [side, turn(m[side])])),
    });
    return {
        ...m,
        fences: m.fences.map(([t, r, c]) => [t, lastRow - 1 - r, lastCol - 1 - c]),
        barriers: m.barriers.map(turn),
        goals: {bottom: m.goals.top.map(turn), top: m.goals.bottom.map(turn)},
        bottom: turn(m.top),
        top: turn(m.bottom),
        walls: {bottom: m.walls.top, top: m.walls.bottom},
    };
}

function resize(map, size, width = size) {
    const oldWidth = map.width ?? map.size;
    const inside = ([r, c]) => r < size && c < width;
    const goals = defaultGoals(size, width), walls = {};
    const next = {
        ...map, size, width, goals, walls,
        fences: map.fences.filter(([, r, c]) => inside([r + 1, c + 1])),
        barriers: map.barriers.filter(inside),
    };
    if (width === size) delete next.width;
    if (map.players === 4) {
        const oldEdges = refereeFour().edgeSeats(map.size, oldWidth), newEdges = refereeFour().edgeSeats(size, width);
        for (const side of refereeFour().sides) {
            const before = edgeGoals(oldEdges[side].goals, map.barriers);
            const fullEdge = before.length === map.goals[side].length &&
                before.every(pos => map.goals[side].some(goal => sameSquare(pos, goal)));
            goals[side] = fullEdge ? edgeGoals(newEdges[side].goals, next.barriers) : map.goals[side].filter(inside);
            const moved = map[side].map((n, axis) => n === oldEdges[side].start[axis] ? newEdges[side].start[axis] : n);
            next[side] = inside(moved) ? moved : newEdges[side].start;
            walls[side] = map.walls[side] === defaultWalls(map.size, oldWidth, 4) ? defaultWalls(size, width, 4) : map.walls[side];
        }
        return next;
    }
    for (const side of ["bottom", "top"]) {
        const oldGoalRow = side === "bottom" ? 0 : map.size - 1;
        // Full default goal rows grow or shrink with the board. Any other goals are kept where they still fit, and
        // none are added, so goals you erased stay erased (his ask, 2026-12-03).
        if (!Game.isGoalRow(map.goals[side], oldWidth, oldGoalRow)) goals[side] = map.goals[side].filter(inside);
        // A start on its home edge stays on the edge, and one on the centre column stays centred, so a bigger board
        // doesn't leave a pawn a row short of the edge or off to one side (a tester's report, 2026-12-05).
        const [r, c] = map[side], edge = side === "bottom" ? map.size - 1 : 0;
        const moved = [r === edge ? (side === "bottom" ? size - 1 : 0) : r, c === Math.floor(oldWidth / 2) ? Math.floor(width / 2) : c];
        next[side] = inside(moved) ? moved : defaultStart(side, size, width);
        walls[side] = map.walls[side] === defaultWalls(map.size, oldWidth) ? defaultWalls(size, width) : map.walls[side];
    }
    return next;
}

// The rules check: null if the map is playable, else what is wrong, in words.
function problem(map) {
    try {
        if (map.players === 4) {
            const Four = refereeFour();
            new Four("local-four", {map: clean(map)});
        } else new Game(true, false, null, map);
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
    const m = clean(map), {size, width = size} = m;
    const index = ([r, c], rows, cols) => {
        if (!Number.isInteger(r) || r < 0 || r >= rows || !Number.isInteger(c) || c < 0 || c >= cols) {
            throw new Error("map: a coordinate is off the board");
        }
        return r * cols + c;
    };
    const square = pos => index(pos, size, width);
    const fences = m.fences.map(([t, r, c]) => {
        if (t !== "h" && t !== "v") throw new Error("map: invalid fence");
        return index([r, c], size - 1, width - 1) + (t === "v" ? (size - 1) * (width - 1) : 0);
    });
    // Square links keep their old layout. Older apps reject the new link version.
    const four = m.players === 4;
    const dimensions = four ? [FOUR_LINK_VERSION, m.name, size, width]
        : m.width === undefined ? [VERSION, m.name, size] : [RECT_LINK_VERSION, m.name, size, width];
    const sides = four ? refereeFour().sides : ["bottom", "top"];
    const json = JSON.stringify([...dimensions, pack(fences), pack(m.barriers.map(square)),
        ...sides.map(side => pack(m.goals[side].map(square))), ...sides.map(side => square(m[side])),
        ...sides.map(side => m.walls[side]), ...(m.barrierFences === false ? [0] : [])]);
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
    if (Array.isArray(map)) {
        const [version, name, size, ...data] = map;
        const four = version === FOUR_LINK_VERSION;
        const width = four || version === RECT_LINK_VERSION ? data.shift() : size;
        const sides = four ? refereeFour().sides : ["bottom", "top"], count = sides.length;
        const fields = 2 + count * 3;
        if (![VERSION, RECT_LINK_VERSION, FOUR_LINK_VERSION].includes(version) || ![fields, fields + 1].includes(data.length)
            || !validDimension(size) || !validDimension(width)) throw new Error("Invalid map link");
        const [fences, barriers] = data;
        const read = (offset, fn) => Object.fromEntries(sides.map((side, i) => [side, fn(data[offset + i])]));
        const area = size * width, slots = width - 1, anchors = (size - 1) * slots;
        const square = n => {
            if (!Number.isInteger(n) || n < 0 || n >= area) throw new Error("Invalid map link");
            return [Math.floor(n / width), n % width];
        };
        return clean({
            name, size, width,
            fences: unpack(fences, 2 * anchors).map(n => {
                const anchor = n % anchors;
                return [n < anchors ? "h" : "v", Math.floor(anchor / slots), anchor % slots];
            }),
            barriers: unpack(barriers, area).map(square),
            ...(four ? {players: 4} : {}),
            goals: read(2, coded => unpack(coded, area).map(square)),
            ...read(2 + count, square),
            walls: read(2 + count * 2, Number),
            barrierFences: data[fields] === 0 ? false : undefined,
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

// A map that looks the same from both ends: turned 180 degrees, or flipped top to bottom, it maps each side's start
// and goals onto the other's. Fence counts are left out (the caller compares them). Then side 2 is side 1 seen from
// the other end, and only who moves first is a real choice (the bot's side pick, 2026-12-05).
function symmetric(map) {
    if (map.players === 4) return false;
    const m = clean(map), lastRow = m.size - 1;
    const flipRow = ([r, c]) => [lastRow - r, c];
    const flipped = {...m, fences: m.fences.map(([t, r, c]) => [t, lastRow - 1 - r, c]), barriers: m.barriers.map(flipRow),
        goals: {bottom: m.goals.top.map(flipRow), top: m.goals.bottom.map(flipRow)}, bottom: flipRow(m.top), top: flipRow(m.bottom)};
    const key = x => {
        const n = clean({...x, walls: undefined, name: ""});
        for (const list of [n.fences, n.barriers, n.goals.bottom, n.goals.top]) list.sort();
        return JSON.stringify(n);
    };
    const own = key(m);
    return key(rotate(m)) === own || key(flipped) === own;
}

// Placement order doesn't change a saved map.
function findIdentical(maps, map) {
    const key = m => {
        const normalized = clean(m);
        for (const list of [normalized.fences, normalized.barriers, ...Object.values(normalized.goals)]) list.sort();
        return JSON.stringify(normalized);
    };
    const wanted = key(map);
    return maps.findIndex(m => key(m) === wanted);
}

// Starter maps. Each passes problem(); the PoC (harness) measures the bot on these too. Only Corner run is still
// offered in the app, first in the Public list (his call, 2026-12-04: "not the biggest fan of... 2 lanes, center box,
// zigzag... i do like corner run"). The other three stay in RETIRED so harness runs and old game records still work.
const STARTERS = [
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
// His public starting set (2026-12-05: "these are the maps i'm going with for public to start"), copied from his
// server copies so they show first and work offline. Server copies that match are merged away by findIdentical.
const FEATURED = [
    {"v":2,"name":"Circle","size":9,"fences":[],"barriers":[[7,0],[8,0],[8,1],[8,7],[8,8],[7,8],[1,8],[0,8],[0,7],[0,1],[0,0],[1,0],[4,3],[4,5],[4,4],[3,4],[5,4]],"goals":{"bottom":[[0,3],[0,4],[0,5],[1,4]],"top":[[7,4],[8,4],[8,3],[8,5]]},"bottom":[8,4],"top":[0,4],"walls":{"bottom":10,"top":10}},
    {"v":2,"name":"Barriers","size":9,"fences":[],"barriers":[[2,0],[0,2],[0,6],[2,8],[6,8],[8,6],[8,2],[6,0],[5,3],[3,3],[3,5],[5,5]],"goals":{"bottom":[[0,0],[0,1],[0,7],[0,8],[4,4],[1,0],[1,8]],"top":[[8,1],[8,7],[8,0],[8,8],[7,8],[7,0],[4,4]]},"bottom":[8,4],"top":[0,4],"walls":{"bottom":100,"top":10}},
    {"v":2,"name":"Diagonal","size":5,"fences":[],"barriers":[],"goals":{"bottom":[[0,0]],"top":[[4,4]]},"bottom":[4,4],"top":[0,0],"walls":{"bottom":5,"top":5}},
    {"v":2,"name":"Soccer","size":19,"width":7,"fences":[],"barriers":[[2,1],[3,2],[2,5],[3,4],[1,1],[0,1],[1,5],[0,5],[18,1],[17,1],[16,2],[16,4],[17,5],[18,5]],"goals":{"bottom":[[0,0],[0,6],[0,2],[0,3],[0,4]],"top":[[18,0],[18,2],[18,3],[18,4],[18,6]]},"bottom":[18,3],"top":[0,3],"walls":{"bottom":100,"top":100}},
    {"v":2,"name":"Crossroads","size":11,"width":5,"fences":[],"barriers":[[3,1],[2,2],[1,3],[7,1],[8,2],[9,3],[5,0]],"goals":{"bottom":[[0,4]],"top":[[10,4]]},"bottom":[10,0],"top":[0,0],"walls":{"bottom":100,"top":100}},
    {"v":2,"name":"Chaos","size":19,"width":7,"fences":[["v",0,0],["v",17,0]],"barriers":[[2,1],[16,1],[3,4],[15,4],[12,3],[6,3],[9,2],[4,2],[14,2],[7,5],[11,5],[9,4],[5,6],[13,6]],"goals":{"bottom":[[18,0]],"top":[[0,0]]},"bottom":[18,1],"top":[0,1],"walls":{"bottom":100,"top":100}},
].map(clean);
// His order (2026-12-05): "Circle, Barriers, Diagonal, Corner run, Soccer, Crossroads, Chaos".
const SAMPLES = ["Circle", "Barriers", "Diagonal", "Corner run", "Soccer", "Crossroads", "Chaos"]
    .map(name => [...FEATURED, ...STARTERS].find(m => m.name === name));
const RETIRED = STARTERS.filter(m => m.name !== "Corner run");

const EVEN_SIZES = [8, 10, 12, 14, 16, 18];  // Escape: a middle of four squares, 8x8 to 18x18 (his range, 2026-12-05)

const api = {VERSION, SIZES, EVEN_SIZES, RETIRED, MIN_SIZE, MAX_SIZE, defaultGoals, defaultWalls, withPlayers, resize, rotate, symmetric, problem, clean, encode, decode, fromHash, findIdentical, SAMPLES, escapeFourStarts, escapeMap, fourModeMap};
root.QMaps = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;

})(typeof self !== "undefined" ? self : globalThis);
