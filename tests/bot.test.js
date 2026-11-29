"use strict";
// Tests for the new bot and the no-walls endgame solver.
const test = require("node:test");
const assert = require("node:assert");
const Q = require("../src/js/engine.js");
const E = require("../src/js/endgame.js");
const { Bot } = require("../src/js/bot.js");
const { isLegal, summarize } = require("../harness/match.js");
const { loadOriginal } = require("../harness/load-original.js");

function mulberry32(a) {
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function replay(codes) {
    const s = Q.State.initial();
    for (const m of codes) { assert.ok(s.canPlay(m), `illegal move ${m}`); s.play(m); }
    return s;
}

// Found by the Astra review: both sides out of walls, pawn 0 on 29 and pawn 1 on 30.
// 38 wins by force, 39 (the only shortest step) loses by force.
const ASTRA_CODES = [150, 118, 121, 160, 170, 90, 146, 193, 131, 199, 208, 184, 183, 99, 164, 136, 114, 145, 190, 165, 67, 13, 58, 22, 49, 31, 48, 40, 39, 38, 29, 30];

test("no-walls endgame: the bot finds the forced win the original pruning misses", () => {
    const s = replay(ASTRA_CODES);
    assert.strictEqual(s.wallsLeft[0] + s.wallsLeft[1], 0);
    const bot = new Bot({ timeMs: 200 });
    assert.strictEqual(bot.chooseMove(s), 38);
    assert.strictEqual(bot.lastStats.solved, true);
});

// Plain minimax on the pawn-only game, independent of the retrograde sweeps.
function minimax(s, depth) {
    // value for the player to move: 1 win, -1 loss, 0 unknown within depth
    if (depth === 0) return 0;
    const buf = new Int16Array(8), n = s.pawnMoves(buf), t = s.turn & 1;
    let best = -1;
    for (let k = 0; k < n; k++) {
        const c = s.clone();
        c.movePawn(buf[k]);
        const v = c.winner === t ? 1 : -minimax(c, depth - 1);
        if (v > best) best = v;
        if (best === 1) break;
    }
    return best;
}

test("race table agrees with plain minimax on random wall layouts", () => {
    const rand = mulberry32(99);
    let checked = 0;
    for (let layout = 0; layout < 6; layout++) {
        // Random legal layout: 20 walls, pawns parked.
        const s = Q.State.initial();
        let placed = 0;
        while (placed < 20) {
            const m = Q.H0 + Math.floor(rand() * 128);
            if (s.canPlay(m)) { s.play(m); placed++; }
        }
        const tab = new E.RaceTable(s);
        for (let trial = 0; trial < 40; trial++) {
            const p0 = Math.floor(rand() * 81), p1 = Math.floor(rand() * 81);
            if (p0 === p1 || ((p0 / 9) | 0) === s.goal[0] || ((p1 / 9) | 0) === s.goal[1]) continue;
            const c = s.clone();
            c.pos[0] = p0; c.pos[1] = p1; c.turn = trial & 1; c.winner = -1;
            const i = E.stateIndex(p0, p1, c.turn);
            const d = tab.depth[i], v = tab.val[i];
            if (v === 0 || d > 9) continue; // keep minimax affordable
            assert.strictEqual(minimax(c, d), v, `layout ${layout} p0 ${p0} p1 ${p1} turn ${c.turn}`);
            if (d > 1) assert.notStrictEqual(minimax(c, d - 1), v, "the solver's depth is not the shortest");
            checked++;
        }
    }
    assert.ok(checked > 50, `only ${checked} positions checked`);
});

test("bot never returns an illegal move and handles odd roots", () => {
    const { Game } = loadOriginal();
    const rand = mulberry32(5);
    for (let g = 0; g < 6; g++) {
        const game = new Game(g % 2 === 0); // both board orientations
        for (let ply = 0; ply < 120 && game.winner === null; ply++) {
            const bot = new Bot({ maxIters: 200 + Math.floor(rand() * 300), timeMs: Infinity, rand });
            const m = bot.chooseMove(Q.State.fromOriginal(game));
            const om = Q.toOriginalMove(m);
            assert.ok(isLegal(game, om), `illegal ${JSON.stringify(om)} at game ${g} ply ${ply}`);
            game.doMove(om, true);
        }
    }
    // maxIters = 0 still returns a legal move instead of crashing.
    const s = replay([67, 13]);
    const m = new Bot({ maxIters: 0 }).chooseMove(s);
    assert.ok(s.canPlay(m));
    // A finished game is refused clearly.
    const done = replay([67, 13]); done.winner = 0;
    assert.throws(() => new Bot({}).chooseMove(done));
});

test("harness referee rejects malformed moves and summary survives long runs", () => {
    const { Game } = loadOriginal();
    const g = new Game(true);
    assert.strictEqual(isLegal(g, [["7", "4"], null, null]), false);
    assert.strictEqual(isLegal(g, [[7, 4], [0, 0], null]), false);
    assert.strictEqual(isLegal(g, [[7, 4], null, null]), true);
    assert.strictEqual(isLegal(g, [null, [7, 0], null]), true);
    let threw = false;
    try { isLegal(g, [null, [8, 0], null]); } catch (e) { threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(isLegal(g, [null, [8, 0], null]), false);
    const rows = Array.from({ length: 1000 }, (_, i) => ({ winner: i % 2 ? "A" : "B", aFirst: i % 2 === 0, msA: Array(200).fill(1), msB: Array(200).fill(2), plies: 50 }));
    const sum = summarize(rows);
    assert.strictEqual(sum.games, 1000);
    assert.strictEqual(sum.msPerMoveA.max, 1);
});

test("persistent bots (tree reuse on) play legal games in both orientations", () => {
    const { Game } = loadOriginal();
    const rand = mulberry32(17);
    for (let g = 0; g < 4; g++) {
        const game = new Game(g % 2 === 0);
        const bots = [new Bot({ maxIters: 600, timeMs: Infinity, rand }), new Bot({ maxIters: 600, timeMs: Infinity, rand })];
        let reusedSomewhere = false;
        for (let ply = 0; ply < 200 && game.winner === null; ply++) {
            const bot = bots[game.pawnIndexOfTurn];
            const om = Q.toOriginalMove(bot.chooseMove(Q.State.fromOriginal(game)));
            if (bot.lastStats.reusedVisits > 0) reusedSomewhere = true;
            assert.ok(isLegal(game, om), `illegal ${JSON.stringify(om)} at game ${g} ply ${ply}`);
            game.doMove(om, true);
        }
        assert.ok(reusedSomewhere, "tree reuse never kicked in");
    }
});
