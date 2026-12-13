"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const A = require("../src/js/analysis.js");
const {Game} = require("../harness/map-start.js").loadReferee(path.join(__dirname, "../src/js"));
// The solver before 2026-12-06 read these right, but it was wrong on 23% of its claims in random locked positions
// (harness/waiting-gate.js). Since then its tables claim only what they prove, and an exact search (exact.js) under a
// cap takes the locked positions they can't tell. That proves his game from move 34 on; 30 to 33 are still too big.
const EARLY_TODO = "plies 30-33 of his game are too big for the exact search (2.9 million positions don't prove ply 33)";

// His reference game (2026-12-04: "Treat this game as a test for future reference, it should be able to find out
// where i lost, or get very close to it, quickly"). The answer was proven by exhaustive search (docs/advisor-notes.md):
// the lead changed at moves 31-36 and 39, and he lost it at 39 (va11), where hc2 or vc3 kept the win.
const TRUE_SWINGS = [31, 32, 33, 34, 35, 36, 39];
const record = require("../harness/map-set/positions/11x5-lost-early.json");
let replayed;
const game = () => replayed || (replayed = A.replay(record, Game));   // one replay, so later tests reuse the verdicts
test("the 11x5 zugzwang game: lost at move 39, hc2 or vc3 kept it, in a few seconds", () => {
    const positions = game(), size = positions[0].size;
    const t0 = Date.now();
    const {swings} = A.turningPoints(positions, record.moves);
    const seconds = (Date.now() - t0) / 1000;
    for (const s of swings) assert.ok(TRUE_SWINGS.includes(s.ply), "a swing that isn't one: " + s.ply);
    const last = swings.at(-1);
    assert.strictEqual(last.ply, 39);
    assert.strictEqual(last.by, "human");
    assert.deepStrictEqual(last.wins.map(m => A.notation(m, size)).sort(), ["hc2", "vc3"]);
    // 30 s, not 5: it takes ~4 s alone but 6.7 s when other test files share the CPU, and GitHub's runners are
    // slower (it failed the 1.0.10 deploy on 12/6). 30 s still catches a search that blows up.
    assert.ok(seconds < 30, "took " + seconds + " s");
});

// 12/12: the exact search had a 3.5 s clock for the whole game, so on a busy PC it ran out before listing vc3 at move
// 39. It now has a budget in positions searched, so a slow clock must give the same answer.
test("the 11x5 zugzwang game: a slow or busy PC finds the same turning point", () => {
    const positions = A.replay(record, Game), size = positions[0].size;   // a fresh replay: nothing cached
    const realNow = Date.now;
    let calls = 0;
    Date.now = () => realNow() + 1000 * calls++;   // every look at the clock costs a second
    let swings;
    try { ({swings} = A.turningPoints(positions, record.moves)); } finally { Date.now = realNow; }
    const last = swings.at(-1);
    assert.strictEqual(last.ply, 39);
    assert.deepStrictEqual(last.wins.map(m => A.notation(m, size)).sort(), ["hc2", "vc3"]);
});

test("the 11x5 zugzwang game: without Labs the clock budget still applies", () => {
    const positions = A.replay(record, Game);
    const realNow = Date.now;
    let calls = 0;
    Date.now = () => realNow() + 10000 * calls++;   // the 3.5 s are gone at the first look
    let swings;
    A.setLabs(false);
    try { ({swings} = A.turningPoints(positions, record.moves)); } finally { Date.now = realNow; A.setLabs(true); }
    assert.ok(!swings.some(s => s.ply === 39), "the clock was not consulted");
});

test("the 11x5 zugzwang game: every change of lead, 31 to 39", {todo: EARLY_TODO}, () => {
    const {swings} = A.turningPoints(game(), record.moves);
    assert.deepStrictEqual(swings.map(s => s.ply), TRUE_SWINGS);
});

test("a locked position reads as solved in the analysis, not 50%", () => {
    const positions = game(), chances = [];
    A.analyze([positions[38], positions[39]], 200, undefined, r => { chances[r.ply] = r.humanChance; });
    assert.deepStrictEqual(chances, [1, 0]);
});

// Expert gave this game's win back three times and missed the only winning fence even at 80,000 searches. With
// waitingPlay it takes a proven winning fence in a standoff.
const expertAt = ply => {
    const Any = require("../src/js/engine-any.js"), {Bot} = require("../src/js/bot.js");
    const positions = game(), size = positions[0].size;
    const bot = new Bot({maxIters: 500, timeMs: Infinity, waitingPlay: 1, openingMoves: 0});
    const move = Any.toOriginalMove(bot.chooseMove(Any.State.fromOriginal(positions[ply])), size, positions[ply].width);
    return {move: A.notation(move, size), winRate: bot.lastStats.winRate};
};
test("Expert with waitingPlay finds a winning fence at ply 38 (hc2 or vc3)", () => {
    const {move, winRate} = expertAt(38);
    assert.ok(["hc2", "vc3"].includes(move), move);
    assert.strictEqual(winRate, 1);
});

test("Expert with waitingPlay finds the only winning fence at ply 30 (hb11)", {todo: EARLY_TODO}, () => {
    const {move, winRate} = expertAt(30);
    assert.strictEqual(move, "hb11");
    assert.strictEqual(winRate, 1);
});
