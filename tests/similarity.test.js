"use strict";

// harness/similarity.js. His rule (2026-12-07): the same key moves are the same puzzle when shifted sideways,
// mirrored, color swapped or put on a bigger board. Checked on his three favorites.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {loadReferee} = require("../harness/map-start.js");
const Tactics = require("../src/js/tactics.js");
const Similarity = require("../harness/similarity.js");
const {Game} = loadReferee(path.resolve(__dirname, "../src/js"));

const {SAME, describe, compare, analyse, check, livePuzzles} = Similarity;
const live = livePuzzles();
const find = id => live.find(p => p.id === id);
const FAVORITES = ["x9-n12-g3a-vs-race-t900-26:65-02", "x9-r3-ww25-vs-avg-6:24-20", "small-5x5-5847:5"];

// Rebuilds a puzzle with every square, fence and move run through the given maps.
function remap(puzzle, id, {square, fence, board = puzzle.board, barriers = []}) {
    const move = ([pawn, h, v]) => [pawn && square(pawn), h && fence(h), v && fence(v)];
    const wall = ([type, r, c]) => [type, ...fence([r, c])];
    const {position} = puzzle;
    return {...puzzle, id, board, move: move(puzzle.move), line: puzzle.line.map(move),
        ...(puzzle.refutes ? {refutes: puzzle.refutes.map(([a, b]) => [move(a), move(b)])} : {}),
        position: {...position, bottom: square(position.bottom), top: square(position.top),
            goals: {bottom: position.goals.bottom.map(square), top: position.goals.top.map(square)},
            barriers: [...position.barriers.map(square), ...barriers],
            fences: position.fences.map(wall), fixed: position.fixed.map(wall)}};
}

const mirrored = puzzle => remap(puzzle, "mirrored", {
    square: ([r, c]) => [r, puzzle.board.cols - 1 - c],
    fence: ([r, c]) => [r, puzzle.board.cols - 2 - c]
});

// The puzzle placed at (down, right) on a rows x cols board. With `closed`, the squares around it are blocked, so it
// plays exactly as before. Without, they are open ground.
function placed(puzzle, id, {rows, cols, down = 0, right = 0, closed = true}) {
    const inside = (r, c) => r >= down && r < down + puzzle.board.rows && c >= right && c < right + puzzle.board.cols;
    const barriers = [];
    for (let r = 0; closed && r < rows; r++) for (let c = 0; c < cols; c++) if (!inside(r, c)) barriers.push([r, c]);
    const shift = ([r, c]) => [r + down, c + right];
    return remap(puzzle, id, {square: shift, fence: shift, board: {rows, cols, map: "test"}, barriers});
}

// The other color solves: it moves on the same turn with the same fences.
const colorSwapped = puzzle => ({...puzzle, id: "swapped", side: puzzle.side === "White" ? "Black" : "White",
    position: {...puzzle.position, turn: puzzle.position.turn + 1, left: [...puzzle.position.left].reverse(),
        humanFirst: !puzzle.position.humanFirst}});

// The same board seen from the other end.
const turnedRound = puzzle => {
    const {rows, cols} = puzzle.board;
    const out = remap(puzzle, "turned", {square: ([r, c]) => [rows - 1 - r, cols - 1 - c],
        fence: ([r, c]) => [rows - 2 - r, cols - 2 - c]});
    const {bottom, top, goals, humanFirst} = out.position;
    return {...out, position: {...out.position, bottom: top, top: bottom,
        goals: {bottom: goals.top, top: goals.bottom}, humanFirst: !humanFirst}};
};

// A variant is only a fair test if the referee accepts its whole line.
function legal(puzzle) {
    const game = Tactics.restore(Tactics.orient(puzzle), Game), solver = game.turn % 2;
    for (const move of Tactics.orient(puzzle).line) {
        assert.equal(Tactics.checkMove(game, move, move), "correct", puzzle.id);
        game.doMove(move, true);
    }
    assert.equal(game.winner?.index, solver, puzzle.id);
    return puzzle;
}

for (const id of FAVORITES) {
    test(`${id}: shifted, mirrored, swapped or on a bigger board it is the same puzzle`, () => {
        const puzzle = find(id), {rows, cols} = puzzle.board, original = describe(puzzle);
        const variants = {
            "shifted two columns": placed(puzzle, "shifted", {rows, cols: cols + 2, right: 2}),
            "mirrored": mirrored(puzzle),
            "on a bigger board": placed(puzzle, "bigger", {rows: rows + 2, cols: cols + 4, down: 1, right: 2}),
            "mirrored and shifted": placed(mirrored(puzzle), "both", {rows, cols: cols + 2, right: 2}),
            "colors swapped": colorSwapped(puzzle),
            "seen from the other end": turnedRound(puzzle)
        };
        for (const [name, variant] of Object.entries(variants)) {
            const result = compare(original, describe(legal(variant)));
            assert.ok(result.score >= SAME, `${name}: score ${result.score}`);
            assert.ok(result.position >= SAME, `${name}: position ${result.position}`);
        }
    });

    test(`${id}: open ground around it leaves the local position unchanged`, () => {
        const puzzle = find(id), {rows, cols} = puzzle.board;
        const open = placed(puzzle, "open", {rows, cols: cols + 2, right: 2, closed: false});
        // Goals widen to the whole new row, as on a real bigger board.
        for (const side of ["bottom", "top"]) {
            const row = open.position.goals[side][0][0];
            open.position.goals[side] = Array.from({length: cols + 2}, (_, c) => [row, c]);
        }
        assert.equal(compare(describe(puzzle), describe(open)).position, 1);
    });
}

test("one starting board is one puzzle, however many moves each file asks for", () => {
    const short = describe(find("small-5x5-5245:7")), long = describe(find("calc-small-5x5-5245:7"));
    assert.notEqual(short.forced, long.forced);
    assert.equal(compare(short, long).score, 1);
});

test("his favorites are three different puzzles", () => {
    const items = FAVORITES.map(id => describe(find(id)));
    for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) assert.ok(compare(items[i], items[j]).score < 0.6);
    }
});

test("the motif tags name what is in each favorite", () => {
    const [race, jump, small] = FAVORITES.map(id => describe(find(id)).tags);
    for (const tag of ["key-fence", "quiet-fence", "pocket-seal", "fence-pair", "one-tempo"]) assert.ok(race.has(tag), tag);
    // "that backwards move sets up a later forced jump from the opponent" (his words).
    for (const tag of ["key-pawn", "back-step", "jump-costs-them", "back-step-for-jump", "one-tempo"]) {
        assert.ok(jump.has(tag), tag);
    }
    for (const tag of ["key-fence", "self-cost-fence", "one-tempo"]) assert.ok(small.has(tag), tag);
    assert.ok(!small.has("back-step"));
});

test("every live puzzle scores inside 0 to 1, the same both ways round", () => {
    const {rows, counts} = analyse(live);
    assert.equal(rows.length, live.length);
    for (const row of rows) {
        for (const value of [row.alone, row.rarity, row.uniqueness]) assert.ok(value >= 0 && value <= 1, row.item.id);
        for (const {score, position} of row.near) assert.ok(score >= 0 && score <= 1 + 1e-9 && position <= 1 + 1e-9);
    }
    for (const tag of Object.keys(counts)) assert.ok(Similarity.WEIGHTS.tags[tag], `no weight for ${tag}`);
    for (let i = 0; i < rows.length; i += 7) {
        const a = rows[i].item, b = rows[(i * 13 + 5) % rows.length].item;
        assert.ok(Math.abs(compare(a, b).score - compare(b, a).score) < 1e-9, `${a.id} ${b.id}`);
    }
});

test("a puzzle with a copy in the set is less unique than one without", () => {
    const [a, b, c] = FAVORITES.map(find);
    const {byId} = analyse([a, mirrored(a), {...mirrored(a), id: "third"}, b, c]);
    assert.ok(byId.get(b.id).uniqueness > byId.get(a.id).uniqueness);
});

test("check() flags a candidate that copies a live puzzle, and a copy among the candidates", () => {
    const puzzle = find(FAVORITES[1]);
    const [copy] = check([mirrored(puzzle)], live);
    assert.ok(copy.copy);
    assert.equal(copy.nearest.id, puzzle.id);
    const [first, second] = check([puzzle, mirrored(puzzle)], live.filter(p => p.id !== puzzle.id));
    assert.ok(!first.copy && second.copy);
});

// Every set the Tactics page serves, public or Labs, is in the live set, so a newly mined puzzle is checked against
// all of them (the 12/12 check found puzzles-hard.json and puzzles-small-hard.json left out).
test("the live set holds every puzzle file the Tactics page serves", () => {
    const page = require("node:fs").readFileSync(path.join(__dirname, "../src/js/tactics-page.js"), "utf8");
    const labs = /async loadLabs\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    const publicSet = /async loadPublic\(\) \{[\s\S]*?\n    \}/.exec(page)[0];
    const served = [...JSON.parse(`[${/\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(labs)[1]}]`).map(set => `puzzles-${set}.json`),
        ...JSON.parse(`[${/\[((?:"[\w-]+",?\s*)+)\]\.map/.exec(publicSet)[1]}]`).map(name => `${name}.json`)];
    assert.ok(served.includes("puzzles-hard.json") && served.includes("puzzles-small-hard.json"));
    for (const file of served) assert.ok(Similarity.LIVE.includes(file), file);
    const ids = new Set(live.map(p => p.id));
    for (const file of served) {
        for (const p of require(path.join(__dirname, "../src/data", file))) assert.ok(ids.has(p.id), `${file}: ${p.id}`);
    }
});
