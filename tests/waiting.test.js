"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const A = require("../src/js/analysis.js");
const {Game} = require("../harness/map-start.js").loadReferee(path.join(__dirname, "../src/js"));
// The solver before 2026-12-06 read these right, but it was wrong on 23% of its claims in random locked positions
// (harness/waiting-gate.js). These stay as todos until a sound method can see them again.
const SOUND_TODO = "waiting.js only claims what its one-sided tables prove (2026-12-06); his game's pockets and moving pawns keep them from proving these, though exact.js did";

// His reference game (2026-12-04: "Treat this game as a test for future reference, it should be able to find out
// where i lost, or get very close to it, quickly"). The answer was proven by exhaustive search (docs/advisor-notes.md):
// the lead changed at moves 31-36 and 39, and he lost it at 39 (va11), where hc2 or vc3 kept the win.
test("the 11x5 zugzwang game: lost at move 39, hc2 or vc3 kept it, in a few seconds", {todo: SOUND_TODO}, () => {
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const positions = A.replay(record, Game), size = positions[0].size;
    const t0 = Date.now();
    const {swings} = A.turningPoints(positions, record.moves);
    const seconds = (Date.now() - t0) / 1000;
    assert.deepStrictEqual(swings.map(s => s.ply), [31, 32, 33, 34, 35, 36, 39]);
    const last = swings.at(-1);
    assert.strictEqual(last.by, "human");
    assert.deepStrictEqual(last.wins.map(m => A.notation(m, size)).sort(), ["hc2", "vc3"]);
    assert.ok(seconds < 5, "took " + seconds + " s");
});

test("a locked position reads as solved in the analysis, not 50%", {todo: SOUND_TODO}, () => {
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const positions = A.replay(record, Game);
    const chances = [];
    A.analyze([positions[38], positions[39]], 200, undefined, r => { chances[r.ply] = r.humanChance; });
    assert.deepStrictEqual(chances, [1, 0]);
});

// Expert gave this game's win back three times and missed the only winning fence even at 80,000 searches. With
// waitingPlay it takes the solver's fence in a standoff.
test("Expert with waitingPlay finds the only winning fences at plies 30 and 38", {todo: SOUND_TODO}, () => {
    const Any = require("../src/js/engine-any.js"), {Bot} = require("../src/js/bot.js");
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const positions = A.replay(record, Game), size = positions[0].size;
    for (const [ply, wins] of [[30, ["hb11"]], [38, ["hc2", "vc3"]]]) {
        const bot = new Bot({maxIters: 500, timeMs: Infinity, waitingPlay: 1, openingMoves: 0});
        const move = Any.toOriginalMove(bot.chooseMove(Any.State.fromOriginal(positions[ply])), size, positions[ply].width);
        assert.ok(wins.includes(A.notation(move, size)), "ply " + ply + ": " + A.notation(move, size));
        assert.strictEqual(bot.lastStats.winRate, 1);
    }
});
