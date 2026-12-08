"use strict";
// The waiting-game solver (src/js/waiting.js) shows its verdicts as proven, so every one must hold against brute
// force (harness/advisor/exact.js, every move for both sides). These positions are ones the solver before 2026-12-06
// got wrong. The full check is node harness/waiting-gate.js (10,000 claims, 0 disagreements).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const W = require("../src/js/waiting.js");
const Any = require("../src/js/engine-any.js");
const {rebuild, exact, judge, position, random} = require("../harness/waiting-gate.js");
const {loadReferee, startingGame} = require("../harness/map-start.js");
const dir = path.join(__dirname, "../src/js");

// Each claim, if any, must match brute force, and each fence it lists must win.
function sound(p) {
    const s = rebuild(p), r = W.solveState(s.clone());
    if (!r) return null;
    const j = judge(s, r, 2e6);
    assert.ok(j.truth >= 0, "brute force should finish here");
    assert.equal(j.said, j.truth, `claimed ${j.said} wins, brute force says ${j.truth}`);
    assert.deepEqual(j.badMoves, []);
    return r;
}

// night-puzzles2's prover gate (seed 1, positions 462 and 590) with the waiting-game rule on: inside the proof search
// the solver called the side to move lost. No fence was legal, but a pawn step made an old slot legal again, and
// brute force wins with that step.
const PROVER_GATE = [
    {rows: 7, cols: 7, pos: [32, 6], walls: [2, 3], turn: 1,
        fences: [0, 2, 4, 6, 8, 10, 13, 15, 18, 20, 22, 25, 28, 31, 37, 45, 47, 48, 50, 52, 55, 57, 60, 62, 69, 70, 71]},
    {rows: 5, cols: 5, pos: [18, 4], walls: [2, 2], turn: 2, fences: [0, 2, 4, 10, 12, 14, 17, 22, 23, 24, 25]}
];

test("the two prover-gate positions: the side to move wins by a pawn step, and no loss is claimed", () => {
    for (const p of PROVER_GATE) {
        const s = rebuild(p);
        assert.equal(exact(s, 2e6), s.toMove);
        sound(p);
    }
});

// More positions the old solver called wrong in harness/waiting-gate.js (seed 1), with waiting spots left too.
const OLD_GATE = [
    {rows: 7, cols: 6, pos: [38, 14], walls: [6, 4], turn: 0,
        fences: [1, 9, 12, 17, 19, 20, 25, 29, 30, 32, 34, 38, 41, 44, 45, 48, 54, 56, 57, 58]},
    {rows: 6, cols: 5, pos: [22, 4], walls: [4, 5], turn: 0, fences: [0, 3, 5, 11, 14, 19, 21, 24, 27, 33, 35, 36, 38]},
    {rows: 5, cols: 5, pos: [18, 2], walls: [6, 0], turn: 0, fences: [1, 5, 7, 8, 11, 18, 19, 26, 28, 29, 31]},
    {rows: 7, cols: 7, pos: [45, 1], walls: [4, 4], turn: 1,
        fences: [5, 9, 11, 13, 17, 18, 20, 23, 24, 26, 29, 30, 35, 37, 39, 40, 42, 44, 57, 58, 67, 68, 70]}
];

test("positions the old solver called wrong get no wrong claim", () => {
    for (const p of OLD_GATE) sound(p);
});

// His 11x5 map, seed 14 of the calibration run (2026-12-04, branch win-calibration): at ply 33 the old solver called a
// win for pawn 1, because one fence made another illegal by walling pawn 0 in, and pawn 0 won the game.
const MAP_11X5_14 = [102, 84, 56, 1, 51, 2, 107, 87, 52, 3, 53, 4, 54, 9, 49, 14, 82, 77, 44, 19, 74, 75, 39, 24, 38, 23,
    37, 22, 32, 27, 33, 28, 34, 59, 68, 64, 61, 92, 116, 119, 129, 105, 71, 134, 95, 97, 100, 29, 28, 34, 27, 33, 22, 32,
    23, 37, 24, 38, 19, 43, 14, 44, 9, 49, 4];

test("the calibration replay: no win claimed for pawn 1 at ply 33, and claims agree one fence later", () => {
    const record = require("../harness/map-set/positions/11x5-lost-early.json");
    const s = Any.State.fromOriginal(startingGame(dir, record.map.map, 1, loadReferee(dir).Game));
    for (let ply = 0; ply < MAP_11X5_14.length; ply++) {
        const r = ply >= 26 && ply <= 50 ? W.solveState(s.clone()) : null;
        if (ply === 33) assert.ok(!r || !r.moverWins, "ply 33: pawn 1 called the winner");
        if (r) {
            // A win: each listed fence leaves the other side lost. A loss: every fence leaves the other side winning.
            const fences = r.moverWins ? r.wins : [];
            if (!r.moverWins) for (let m = s.H0; m < s.numMoves; m++) if (s.canPlay(m)) fences.push(m);
            for (const m of fences) {
                const c = s.clone();
                c.play(m);
                const after = W.solveState(c);
                assert.ok(!after || after.moverWins !== r.moverWins, `ply ${ply}: fence ${m - s.H0} contradicts the claim`);
            }
        }
        s.play(MAP_11X5_14[ply]);
    }
    assert.equal(s.winner, 0);
});

// A small version of the gate: the first 25 claims from a fixed seed, each checked by brute force.
test("25 random locked positions with a claim all agree with brute force", () => {
    let claims = 0;
    for (let i = 0; claims < 25 && i < 20000; i++) {
        const rand = random(Math.imul(7, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b));
        const {state} = position(rand, i, true);
        const r = W.solveState(state.clone());
        if (!r) continue;
        const j = judge(state, r, 4e5);
        if (j.truth < 0) continue;  // brute force hit its limit or a repetition
        assert.ok(!j.bad, `position ${i}: ${JSON.stringify(j)}`);
        claims++;
    }
    assert.equal(claims, 25);
});
