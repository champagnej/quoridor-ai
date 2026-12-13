"use strict";
/*
* How alike two tactics puzzles are, from 0 to 1, and how unusual one is inside a set.
*
* His rule (2026-12-07): the key moves are what matter. "A puzzle with the same moves but only on a bigger board, or
* translated to the left/right a few squares are the same puzzle... the key puzzle moves are the ones that matter, not
* the exact race trajectory". So every move and wall is measured from the pawns, never by board square. The solver
* always plays up the board (Tactics.orient), which makes a color swap invisible, and each pair is also compared with
* one side mirrored left to right.
*
*   idea      the key moves (the solver moves the puzzle asks for, and the replies to them), the motif tags read off
*             the line, the shape of the line, and the tempo margin at the end
*   position  pawns, walls and fences in hand in the area around the key moves
*   score     WEIGHTS.combined of the two
*
* Walls here are placed fences only. The board's edge and blocked squares are not walls, so a shift or a bigger board
* changes nothing. The one thing this misses is a puzzle that turns on a blocked square in the middle of a map.
*
*   node harness/similarity.js --check candidates.json   nearest live puzzle and uniqueness for each candidate
*   node harness/similarity-report.js                    the report and the calibration page
*/
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dir = path.resolve(__dirname, "../src/js");
const Any = require(path.join(dir, "engine-any.js"));
const Tactics = require(path.join(dir, "tactics.js"));
const {Game} = require("./map-start.js").loadReferee(dir);

// Every number that can be tuned from his "same idea / different" answers.
const WEIGHTS = {
    combined: {idea: 0.75, position: 0.25},
    idea: {keys: 0.55, motifs: 0.30, shape: 0.10, margin: 0.05},
    ply: {first: 2, solver: 1, reply: 0.5},
    pawnMove: {step: 0.35, other: 0.25, progress: 0.10, jump: 0.10, walls: 0.20},
    fenceMove: {fromThem: 0.35, fromMe: 0.15, effect: 0.15, walls: 0.35},
    position: {pawns: 0.30, walls: 0.55, hand: 0.15},
    // The long race at the end of a line barely counts, so length is the smallest part of the shape.
    shape: {forced: 0.45, fences: 0.45, length: 0.10},
    tags: {
        "back-step-for-jump": 3, "jump-costs-them": 2, "back-step": 2, "pocket-seal": 2, "quiet-fence": 2,
        "defender-fence": 1.5, "self-cost-fence": 1, "fence-pair": 1, "own-jump": 1, "key-fence": 1, "key-pawn": 1,
        "one-tempo": 0.5
    },
    uniqueness: {neighbors: 0.7, rarity: 0.3},
    nearest: 4,       // neighbors averaged for uniqueness
    rareTags: 3,      // a puzzle's rarest tags averaged for rarity
    window: 4,        // how far from a key move a wall still counts, in half squares
    reach: 3          // offsets past this many squares all read as "far"
};
const SAME = 0.95;    // at or above this the two are one puzzle

const clamp = v => Math.max(-WEIGHTS.reach, Math.min(WEIGHTS.reach, v));
const closeness = (a, b) => Math.max(0, 1 - (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])) / 3);

// A fence as the two square edges it blocks, in half squares: (even, odd) lies flat, (odd, even) stands upright.
function segments(type, row, col) {
    const x = 2 * col, y = 2 * row;
    return type === "h" ? [[x, y + 1], [x + 2, y + 1]] : [[x + 1, y], [x + 1, y + 2]];
}

// The walls within reach of any focus point, written as offsets from `origin` (all in half squares).
function wallsNear(walls, focuses, origin) {
    const out = new Set();
    for (const [x, y] of walls) {
        if (focuses.some(([fx, fy]) => Math.abs(x - fx) <= WEIGHTS.window && Math.abs(y - fy) <= WEIGHTS.window)) {
            out.add(`${x - origin[0]},${y - origin[1]}`);
        }
    }
    return out;
}

function overlap(a, b) {
    if (!a.size && !b.size) return 1;
    let both = 0;
    for (const item of a) if (b.has(item)) both++;
    return both / (a.size + b.size - both);
}

// Does the fence leave them in a pocket: much longer to go, and the new way starts by walking back?
function sealsPocket(before, after, side) {
    const cell = before.pos[side], old = before.distanceMap(side), now = after.distanceMap(side);
    if (now[cell] - old[cell] < 3) return false;
    const {delta} = after.shape;
    for (let at = cell; now[at] > 0;) {
        const next = [0, 1, 2, 3].filter(k => after.open[at] & (1 << k)).map(k => at + delta[k])
            .find(n => now[n] === now[at] - 1);
        if (next === undefined) return false;
        if (old[next] > old[cell]) return true;
        at = next;
    }
    return false;
}

// The whole start seen from the solver's side, read whichever way round sorts first. Equal keys mean one puzzle:
// the same board, pawns, goals and fences in hand, so the same winning move, however many moves each file asks for.
function boardKey(puzzle) {
    const {board, position} = Tactics.orient(puzzle), me = position.turn % 2;
    const read = flip => {
        const square = ([r, c]) => `${r},${flip ? board.cols - 1 - c : c}`;
        const wall = ([type, r, c]) => `${type}${r},${flip ? board.cols - 2 - c : c}`;
        return JSON.stringify([board.rows, board.cols, square(position.bottom), square(position.top),
            position.goals.bottom.map(square).sort(), position.goals.top.map(square).sort(),
            position.barriers.map(square).sort(), [...position.fixed, ...position.fences].map(wall).sort(),
            position.left[me], position.left[1 - me]]);
    };
    return [read(false), read(true)].sort()[0];
}

// One puzzle, reduced to what the comparison reads.
function describe(puzzle) {
    const shown = Tactics.orient(puzzle), {position, line} = shown;
    const game = Tactics.restore(shown, Game);
    let state = Any.State.fromOriginal(game);
    const me = state.toMove, cols = shown.board.cols;
    const forced = Tactics.forcedCount(puzzle);
    const keyPlies = Math.min(line.length, 2 * forced);   // the asked moves, the replies between, and one after
    const at = cell => [cell % cols, Math.floor(cell / cols)];
    const half = ([x, y]) => [2 * x, 2 * y];
    const walls = [...position.fixed, ...position.fences].flatMap(([type, r, c]) => segments(type, r, c));
    const start = {me: at(state.pos[me]), them: at(state.pos[me ^ 1])};
    const left = [position.left[me], position.left[me ^ 1]];
    // A one-row goal, wherever that row is on the board: a step further from the row is a step away.
    const goalRow = position.goals.bottom.every(([r]) => r === position.goals.bottom[0][0]) ? position.goals.bottom[0][0] : null;
    const tags = new Set();
    const keys = [], focuses = [half(start.me), half(start.them)];
    let backStepped = false, keyFences = 0;

    for (let ply = 0; ply < line.length; ply++) {
        const move = line[ply], side = state.toMove, mine = side === me, key = ply < keyPlies;
        const from = at(state.pos[side]), other = at(state.pos[side ^ 1]);
        const before = state.clone();
        const dist = [before.dist(0), before.dist(1)];
        if (!game.doMove(move, true)) throw new Error(`${puzzle.id}: illegal move at ply ${ply + 1}`);
        state = Any.State.fromOriginal(game);
        let entry, focus;
        if (move[0]) {
            const [r, c] = move[0];
            const step = [c - from[0], r - from[1]];
            const jump = Math.abs(step[0]) + Math.abs(step[1]) === 2;
            const progress = dist[side] - state.dist(side);
            const back = progress < 0 || (goalRow !== null && progress <= 0 &&
                Math.abs(r - goalRow) > Math.abs(from[1] - goalRow));
            focus = half([c, r]);
            entry = {type: "pawn", mine, step, jump, progress: Math.sign(progress),
                other: [clamp(other[0] - from[0]), clamp(other[1] - from[1])]};
            if (mine && key && back) {
                backStepped = true;
                tags.add("back-step");
            }
            if (mine && key && jump) tags.add("own-jump");
            // A jump that gets them no closer: their way forward ran through the solver's square.
            if (!mine && jump && progress <= 0) {
                tags.add("jump-costs-them");
                if (backStepped) tags.add("back-step-for-jump");
            }
        } else {
            const type = move[1] ? "h" : "v", [r, c] = move[1] || move[2];
            const centre = [c + 0.5, r + 0.5];
            const theirs = state.dist(side ^ 1) - dist[side ^ 1], own = state.dist(side) - dist[side];
            const them = mine ? other : from, solver = mine ? from : other;
            focus = half(centre);
            entry = {type, mine, gain: Math.min(4, theirs), cost: Math.min(2, own),
                fromThem: [clamp(centre[0] - them[0]), clamp(centre[1] - them[1])],
                fromMe: [clamp(centre[0] - solver[0]), clamp(centre[1] - solver[1])]};
            if (!mine) tags.add("defender-fence");
            else {
                if (sealsPocket(before, state, me ^ 1)) tags.add("pocket-seal");
                if (key) {
                    keyFences++;
                    if (theirs === 0) tags.add("quiet-fence");
                    if (own > 0) tags.add("self-cost-fence");
                }
            }
        }
        if (key) {
            entry.walls = wallsNear(walls, [focus], focus);
            keys.push(entry);
            focuses.push(focus);
        }
        if (!move[0]) walls.push(...segments(move[1] ? "h" : "v", ...(move[1] || move[2])));
    }

    // A fence of theirs that punishes the tempting move has to be seen coming, even if the line never shows one.
    if (left[1] > 0 && (shown.refutes || []).some(([, reply]) => !reply[0])) tags.add("defender-fence");
    if (keyFences >= 2) tags.add("fence-pair");
    tags.add(line[0][0] ? "key-pawn" : "key-fence");
    const margin = game.winner?.index === me ? state.dist(me ^ 1) : null;   // how many steps they were short
    if (margin === 1) tags.add("one-tempo");

    const boardWalls = [...position.fixed, ...position.fences].flatMap(([type, r, c]) => segments(type, r, c));
    const view = {
        keys,
        them: [clamp(start.them[0] - start.me[0]), clamp(start.them[1] - start.me[1])],
        walls: wallsNear(boardWalls, focuses, half(start.me)),
        hand: left.map(n => Math.min(3, n))
    };
    return {
        id: puzzle.id, board: `${shown.board.rows}x${shown.board.cols}`, start: boardKey(puzzle), tags, margin, forced,
        fences: keyFences, length: line.length, views: [view, mirror(view)],
        losingMoves: puzzle.losingMoves ?? puzzle.checks?.losingMoves ?? null,
        proven: puzzle.verification !== "engine search"
    };
}

function mirror(view) {
    const flip = ([x, y]) => [-x || 0, y];
    const flipWalls = walls => new Set([...walls].map(w => flip(w.split(",").map(Number)).join(",")));
    return {
        hand: view.hand, them: flip(view.them), walls: flipWalls(view.walls),
        keys: view.keys.map(k => ({...k, walls: flipWalls(k.walls),
            ...(k.type === "pawn" ? {step: flip(k.step), other: flip(k.other)}
                : {fromThem: flip(k.fromThem), fromMe: flip(k.fromMe)})}))
    };
}

function moveLikeness(a, b) {
    if (a.type !== b.type) return 0;
    const walls = overlap(a.walls, b.walls);
    if (a.type === "pawn") {
        const w = WEIGHTS.pawnMove;
        return w.step * (a.step[0] === b.step[0] && a.step[1] === b.step[1]) + w.other * closeness(a.other, b.other) +
            w.progress * (a.progress === b.progress) + w.jump * (a.jump === b.jump) + w.walls * walls;
    }
    const w = WEIGHTS.fenceMove;
    return w.fromThem * closeness(a.fromThem, b.fromThem) + w.fromMe * closeness(a.fromMe, b.fromMe) +
        w.effect * ((a.gain === b.gain) + (a.cost === b.cost)) / 2 + w.walls * walls;
}

// Move by move from the first. A move one puzzle has and the other lacks counts as no match.
function keyLikeness(a, b) {
    const {ply} = WEIGHTS;
    let sum = 0, total = 0;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const weight = i === 0 ? ply.first : i % 2 ? ply.reply : ply.solver;
        total += weight;
        if (a[i] && b[i]) sum += weight * moveLikeness(a[i], b[i]);
    }
    return total ? sum / total : 0;
}

function tagLikeness(a, b) {
    let both = 0, either = 0;
    for (const tag of new Set([...a, ...b])) {
        either += WEIGHTS.tags[tag];
        if (a.has(tag) && b.has(tag)) both += WEIGHTS.tags[tag];
    }
    return either ? both / either : 1;
}

const ratio = (a, b) => a === b ? 1 : Math.min(a, b) / Math.max(a, b);

// a, b: results of describe(). The better of the two left-right readings.
function compare(a, b) {
    const w = WEIGHTS;
    const motifs = tagLikeness(a.tags, b.tags);
    const shape = w.shape.forced * ratio(a.forced, b.forced) + w.shape.fences * ratio(a.fences, b.fences) +
        w.shape.length * ratio(a.length, b.length);
    const margin = a.margin === b.margin ? 1 : 0;
    const mine = a.views[0];
    let best = null, position = 0;
    for (const [mirrored, view] of b.views.entries()) {
        const keys = keyLikeness(mine.keys, view.keys);
        const here = w.position.pawns * closeness(mine.them, view.them) + w.position.walls * overlap(mine.walls, view.walls) +
            w.position.hand * ((mine.hand[0] === view.hand[0]) + (mine.hand[1] === view.hand[1])) / 2;
        const idea = w.idea.keys * keys + w.idea.motifs * motifs + w.idea.shape * shape + w.idea.margin * margin;
        const score = w.combined.idea * idea + w.combined.position * here;
        position = Math.max(position, here);
        if (!best || score > best.score) best = {score, idea, keys, motifs, mirrored: !!mirrored};
    }
    if (a.start === b.start) return {...best, score: 1, idea: 1, keys: 1, motifs: 1, position: 1};
    return {...best, position};
}

// For each puzzle: its nearest neighbors, and uniqueness two ways. Relative to this set, so recompute when it changes.
function analyse(puzzles) {
    const items = puzzles.map(p => p.tags ? p : describe(p));
    const n = items.length, counts = {};
    for (const item of items) for (const tag of item.tags) counts[tag] = (counts[tag] || 0) + 1;
    const near = items.map(() => []);
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const result = compare(items[i], items[j]);
            near[i].push({id: items[j].id, index: j, ...result});
            near[j].push({id: items[i].id, index: i, ...result});
        }
    }
    const rows = items.map((item, i) => {
        near[i].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        return {item, near: near[i], ...unique(item, near[i], counts, n)};
    });
    return {rows, counts, byId: new Map(rows.map(r => [r.item.id, r]))};
}

function unique(item, near, counts, total) {
    const closest = near.slice(0, WEIGHTS.nearest);
    const alone = closest.length ? 1 - closest.reduce((sum, x) => sum + x.score, 0) / closest.length : 1;
    const rare = [...item.tags].map(tag => Math.log(total / Math.max(1, counts[tag] || 0)) / Math.log(Math.max(2, total)))
        .sort((a, b) => b - a).slice(0, WEIGHTS.rareTags);
    const rarity = rare.reduce((sum, x) => sum + x, 0) / WEIGHTS.rareTags;
    return {alone, rarity, uniqueness: WEIGHTS.uniqueness.neighbors * alone + WEIGHTS.uniqueness.rarity * rarity};
}

// Every set a new puzzle must not copy: the ones the app loads, public and Labs, plus the middlegame set it holds back.
// puzzles-round1.json is retired. A builder that rewrites one of these passes the others as `files`.
const LIVE = ["puzzles.json", "puzzles-hard.json", "puzzles-multi.json", "puzzles-calc.json", "puzzles-small-hard.json",
    "puzzles-middle.json", "puzzles-small-search.json"];

function livePuzzles(data = path.resolve(__dirname, "../src/data"), files = LIVE) {
    const seen = new Map();
    for (const file of files) {
        for (const p of JSON.parse(fs.readFileSync(path.join(data, file), "utf8"))) if (!seen.has(p.id)) seen.set(p.id, p);
    }
    return [...seen.values()];
}

// For a builder: each candidate against the live set (and the candidates before it), without rebuilding every pair.
function check(candidates, live = livePuzzles()) {
    const items = live.map(describe), counts = {};
    for (const item of items) for (const tag of item.tags) counts[tag] = (counts[tag] || 0) + 1;
    return candidates.map(candidate => {
        const item = describe(candidate);
        const near = items.filter(other => other.id !== item.id).map(other => ({id: other.id, ...compare(item, other)}))
            .sort((a, b) => b.score - a.score);
        const result = {id: item.id, tags: [...item.tags], nearest: near[0] ?? null,
            copy: !!near[0] && near[0].score >= SAME, ...unique(item, near, counts, items.length + 1)};
        items.push(item);
        for (const tag of item.tags) counts[tag] = (counts[tag] || 0) + 1;
        return result;
    });
}

module.exports = {WEIGHTS, SAME, LIVE, boardKey, describe, compare, analyse, check, livePuzzles, sealsPocket};

if (require.main === module) {
    try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (error) { /* not allowed here */ }
    const [flag, file] = process.argv.slice(2);
    if (flag !== "--check" || !file) {
        console.log("usage: node harness/similarity.js --check candidates.json");
        process.exit(1);
    }
    for (const r of check(JSON.parse(fs.readFileSync(file, "utf8")))) {
        console.log(`${r.id}  uniqueness ${r.uniqueness.toFixed(2)}  nearest ${r.nearest?.id ?? "-"} ` +
            `${r.nearest ? r.nearest.score.toFixed(2) : ""}${r.copy ? "  NEAR-COPY" : ""}  ${r.tags.join(", ")}`);
    }
}
